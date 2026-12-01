const Membership = require('../models/membership.model');
const User = require('../models/user.model');
const Workspace = require('../models/workspace.model');
const { WORKSPACE_ROLES, isWorkspaceRole } = require('../config/authorization');
const ApiError = require('../utils/api-error');
const { objectIdToString, toObjectId } = require('../utils/mongo-id');
const { isEligibleAccount } = require('./authentication.service');
const { recordAuditEvent } = require('./audit.service');

const WORKSPACE_ACCESS_DENIED = Object.freeze({
  statusCode: 403,
  code: 'WORKSPACE_ACCESS_DENIED',
  message: 'Workspace access is not available.',
});
const INVALID_WORKSPACE_NAME = Object.freeze({
  statusCode: 400,
  code: 'INVALID_WORKSPACE_NAME',
  message: 'A valid workspace name is required.',
});
const WORKSPACE_NOT_FOUND = Object.freeze({
  statusCode: 404,
  code: 'WORKSPACE_NOT_FOUND',
  message: 'Workspace was not found.',
});

function workspaceAccessDenied() {
  return new ApiError(
    WORKSPACE_ACCESS_DENIED.statusCode,
    WORKSPACE_ACCESS_DENIED.code,
    WORKSPACE_ACCESS_DENIED.message,
  );
}

function invalidWorkspaceName() {
  return new ApiError(
    INVALID_WORKSPACE_NAME.statusCode,
    INVALID_WORKSPACE_NAME.code,
    INVALID_WORKSPACE_NAME.message,
  );
}

function workspaceNotFound() {
  return new ApiError(
    WORKSPACE_NOT_FOUND.statusCode,
    WORKSPACE_NOT_FOUND.code,
    WORKSPACE_NOT_FOUND.message,
  );
}

function getQueryResult(query, selection) {
  return query.select(selection).lean();
}

function isValidWorkspaceRecord(workspace) {
  return (
    workspace !== null &&
    typeof workspace === 'object' &&
    objectIdToString(workspace._id) !== null &&
    typeof workspace.name === 'string' &&
    workspace.status === 'active'
  );
}

function toWorkspaceSummary(workspace) {
  return {
    id: objectIdToString(workspace._id),
    name: workspace.name,
    status: workspace.status,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

function createWorkspaceService({
  workspaceModel = Workspace,
  membershipModel = Membership,
  userModel = User,
  audit = recordAuditEvent,
} = {}) {
  if (
    !workspaceModel ||
    typeof workspaceModel.create !== 'function' ||
    typeof workspaceModel.find !== 'function' ||
    typeof workspaceModel.findOne !== 'function' ||
    !workspaceModel.db ||
    typeof workspaceModel.db.startSession !== 'function'
  ) {
    throw new TypeError(
      'A workspace model with queries and transaction support is required.',
    );
  }
  if (
    !membershipModel ||
    typeof membershipModel.create !== 'function' ||
    typeof membershipModel.find !== 'function' ||
    typeof membershipModel.findOne !== 'function'
  ) {
    throw new TypeError(
      'A membership model with create and lookup methods is required.',
    );
  }
  if (!userModel || typeof userModel.findById !== 'function') {
    throw new TypeError('A user model with a lookup method is required.');
  }
  if (typeof audit !== 'function') {
    throw new TypeError('An audit service function is required.');
  }

  async function findEligibleUser(userId) {
    const objectId = toObjectId(userId);
    if (!objectId) {
      return null;
    }

    const user = await userModel
      .findById(objectId)
      .select('_id status emailVerifiedAt');

    if (
      !user ||
      objectIdToString(user._id) !== objectId.toHexString() ||
      !isEligibleAccount(user)
    ) {
      return null;
    }

    return user;
  }

  async function createWorkspace(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw invalidWorkspaceName();
    }

    const name =
      typeof input.name === 'string' ? input.name.trim() : '';
    if (
      name.length === 0 ||
      name.length > 120 ||
      /[\u0000-\u001f\u007f]/.test(name)
    ) {
      throw invalidWorkspaceName();
    }

    if (
      typeof input.requestId !== 'string' ||
      input.requestId.trim().length === 0
    ) {
      throw new TypeError('A request ID is required for workspace creation.');
    }

    const user = await findEligibleUser(input.userId);
    if (!user) {
      throw workspaceAccessDenied();
    }

    const transactionSession = await workspaceModel.db.startSession();
    let result;

    try {
      await transactionSession.withTransaction(async () => {
        const [workspace] = await workspaceModel.create(
          [{ name, status: 'active', createdBy: user._id }],
          { session: transactionSession },
        );
        if (!isValidWorkspaceRecord(workspace)) {
          throw new TypeError('The created workspace record is invalid.');
        }

        const [membership] = await membershipModel.create(
          [
            {
              workspaceId: workspace._id,
              userId: user._id,
              role: WORKSPACE_ROLES.BROKERAGE_OWNER,
              status: 'active',
              createdBy: user._id,
            },
          ],
          { session: transactionSession },
        );
        if (
          !membership ||
          objectIdToString(membership._id) === null ||
          objectIdToString(membership.workspaceId) !==
            objectIdToString(workspace._id) ||
          objectIdToString(membership.userId) !==
            objectIdToString(user._id) ||
          membership.role !== WORKSPACE_ROLES.BROKERAGE_OWNER ||
          membership.status !== 'active'
        ) {
          throw new TypeError('The created owner membership is invalid.');
        }

        await audit(
          {
            requestId: input.requestId,
            actorId: user._id,
            workspaceId: workspace._id,
            action: 'workspace.created',
            targetType: 'Workspace',
            targetId: workspace._id,
            after: { name, status: 'active' },
          },
          { session: transactionSession },
        );
        await audit(
          {
            requestId: input.requestId,
            actorId: user._id,
            workspaceId: workspace._id,
            action: 'membership.created',
            targetType: 'Membership',
            targetId: membership._id,
            after: {
              role: WORKSPACE_ROLES.BROKERAGE_OWNER,
              status: 'active',
            },
          },
          { session: transactionSession },
        );

        result = {
          workspace: toWorkspaceSummary(workspace),
          membership: {
            id: objectIdToString(membership._id),
            role: membership.role,
            status: membership.status,
          },
        };
      });
    } finally {
      await transactionSession.endSession();
    }

    if (!result) {
      throw new Error('Workspace creation transaction did not complete.');
    }

    return result;
  }

  async function listUserWorkspaces(userId) {
    const user = await findEligibleUser(userId);
    if (!user) {
      throw workspaceAccessDenied();
    }

    const memberships = await getQueryResult(
      membershipModel.find({ userId: user._id, status: 'active' }),
      '_id userId workspaceId role status',
    );
    if (!Array.isArray(memberships)) {
      throw new TypeError('The workspace membership query returned invalid data.');
    }
    if (memberships.length === 0) {
      return [];
    }

    for (const membership of memberships) {
      if (
        !membership ||
        membership.status !== 'active' ||
        objectIdToString(membership._id) === null ||
        objectIdToString(membership.userId) !== objectIdToString(user._id) ||
        objectIdToString(membership.workspaceId) === null ||
        !isWorkspaceRole(membership.role)
      ) {
        throw new TypeError('An active workspace membership record is invalid.');
      }
    }

    const workspaceIds = memberships.map((membership) =>
      toObjectId(membership.workspaceId),
    );
    const workspaces = await getQueryResult(
      workspaceModel.find({
        _id: { $in: workspaceIds },
        status: 'active',
      }),
      '_id name status createdAt updatedAt',
    );
    if (!Array.isArray(workspaces)) {
      throw new TypeError('The workspace query returned invalid data.');
    }

    const workspacesById = new Map(
      workspaces
        .filter(isValidWorkspaceRecord)
        .map((workspace) => [objectIdToString(workspace._id), workspace]),
    );

    return memberships.flatMap((membership) => {
      const workspace = workspacesById.get(
        objectIdToString(membership.workspaceId),
      );
      if (!workspace) {
        return [];
      }

      return [
        {
          workspace: toWorkspaceSummary(workspace),
          membership: {
            id: objectIdToString(membership._id),
            role: membership.role,
            status: membership.status,
          },
        },
      ];
    });
  }

  async function getWorkspaceDetails(workspaceId) {
    const workspaceObjectId = toObjectId(workspaceId);
    if (!workspaceObjectId) {
      throw workspaceNotFound();
    }

    const workspace = await getQueryResult(
      workspaceModel.findOne({
        _id: workspaceObjectId,
        status: 'active',
      }),
      '_id name status createdAt updatedAt',
    );
    if (!isValidWorkspaceRecord(workspace)) {
      throw workspaceNotFound();
    }

    return toWorkspaceSummary(workspace);
  }

  async function validateWorkspaceMembership(userId, workspaceId) {
    const user = await findEligibleUser(userId);
    const workspaceObjectId = toObjectId(workspaceId);
    if (!user || !workspaceObjectId) {
      return null;
    }

    const membership = await getQueryResult(
      membershipModel.findOne({
        userId: user._id,
        workspaceId: workspaceObjectId,
        status: 'active',
      }),
      '_id userId workspaceId role status',
    );
    if (
      !membership ||
      membership.status !== 'active' ||
      objectIdToString(membership.userId) !== objectIdToString(user._id) ||
      objectIdToString(membership.workspaceId) !==
        workspaceObjectId.toHexString() ||
      objectIdToString(membership._id) === null ||
      !isWorkspaceRole(membership.role)
    ) {
      return null;
    }

    const workspace = await getQueryResult(
      workspaceModel.findOne({
        _id: workspaceObjectId,
        status: 'active',
      }),
      '_id status',
    );
    if (
      !workspace ||
      workspace.status !== 'active' ||
      objectIdToString(workspace._id) !== workspaceObjectId.toHexString()
    ) {
      return null;
    }

    return {
      id: objectIdToString(membership._id),
      userId: objectIdToString(membership.userId),
      workspaceId: objectIdToString(membership.workspaceId),
      role: membership.role,
      status: membership.status,
    };
  }

  return {
    createWorkspace,
    getWorkspaceDetails,
    listUserWorkspaces,
    validateWorkspaceMembership,
  };
}

module.exports = {
  createWorkspaceService,
};
