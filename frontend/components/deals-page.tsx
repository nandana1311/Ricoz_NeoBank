"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "@/components/auth-provider";
import { useWorkspace } from "@/components/workspace-provider";
import { ApiClientError } from "@/lib/api-client.mjs";
import type {
  CreateDealInput,
  Deal,
  DealInput,
  UpdateDealInput,
} from "@/lib/deal-api.mjs";
import { dealApi } from "@/lib/deal-api.mjs";
import {
  getAvailableDealStatuses,
  type DealStatus,
} from "@/lib/deal-lifecycle.mjs";
import {
  dealListReducer,
  initialDealListState,
} from "@/lib/deal-state.mjs";
import type { DealListOptions } from "@/lib/deal-api.mjs";

type DealFormValues = {
  dealCode: string;
  title: string;
  propertyReference: string;
  propertyAddress: string;
  transactionType: string;
  clientName: string;
  expectedCloseDate: string;
  source: string;
  notes: string;
};

type MutableDealInput = {
  -readonly [Field in keyof DealInput]: DealInput[Field];
};

const EMPTY_FORM: DealFormValues = {
  dealCode: "",
  title: "",
  propertyReference: "",
  propertyAddress: "",
  transactionType: "",
  clientName: "",
  expectedCloseDate: "",
  source: "",
  notes: "",
};

const STATUS_LABELS: Record<DealStatus, string> = {
  prospecting: "Prospecting",
  qualified: "Qualified",
  negotiation: "Negotiation",
  closed: "Closed",
  lost: "Lost",
  archived: "Archived",
};

const MAX_DEAL_OFFSET = 10000;

const DEAL_STATUS_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ["", "All statuses"],
  ["prospecting", STATUS_LABELS.prospecting],
  ["qualified", STATUS_LABELS.qualified],
  ["negotiation", STATUS_LABELS.negotiation],
  ["closed", STATUS_LABELS.closed],
  ["lost", STATUS_LABELS.lost],
  ["archived", STATUS_LABELS.archived],
];

const EDITABLE_TEXT_FIELDS = [
  ["title", "Deal title", 160],
  ["propertyReference", "Property reference", 100],
  ["propertyAddress", "Property address", 500],
  ["transactionType", "Transaction type", 80],
  ["clientName", "Client name", 160],
  ["source", "Source", 100],
] as const;

const OPTIONAL_TEXT_FIELDS = [
  "propertyReference",
  "propertyAddress",
  "transactionType",
  "clientName",
  "source",
] as const;

function isSessionExpired(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 401 || error.code === "AUTHENTICATION_REQUIRED")
  );
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    if (error.code === "DEAL_REFERENCE_CONFLICT") {
      return "That deal reference is already used in this workspace.";
    }
    if (error.code === "INVALID_DEAL_REQUEST") {
      return "Check the deal fields and try again.";
    }
    if (error.code === "INVALID_DEAL_STATUS_TRANSITION") {
      return "That status change is no longer available. Reload the deal and try again.";
    }
    if (error.status === 403 || error.code === "FORBIDDEN") {
      return "Your workspace role does not allow this deal action.";
    }
    if (error.status === 401 || error.code === "AUTHENTICATION_REQUIRED") {
      return "Your session has expired. Sign in again to continue.";
    }
    return error.message;
  }
  return fallback;
}

function formValuesFromDeal(deal: Deal): DealFormValues {
  return {
    dealCode: deal.dealCode,
    title: deal.title,
    propertyReference: deal.propertyReference || "",
    propertyAddress: deal.propertyAddress || "",
    transactionType: deal.transactionType || "",
    clientName: deal.clientName || "",
    expectedCloseDate: deal.expectedCloseDate?.slice(0, 10) || "",
    source: deal.source || "",
    notes: deal.notes || "",
  };
}

function toDealInput(
  values: DealFormValues,
  mode: "create" | "edit",
): DealInput {
  const input: MutableDealInput = { title: values.title.trim() };
  if (mode === "create") {
    input.dealCode = values.dealCode.trim();
  }
  for (const field of OPTIONAL_TEXT_FIELDS) {
    const value = values[field].trim();
    if (mode === "edit") {
      input[field] = value || null;
    } else if (value) {
      input[field] = value;
    }
  }
  if (mode === "edit") {
    input.expectedCloseDate = values.expectedCloseDate || null;
  } else if (values.expectedCloseDate) {
    input.expectedCloseDate = values.expectedCloseDate;
  }
  return input;
}

function formatDate(value: string | null): string {
  if (!value) {
    return "Not set";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not set"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date);
}

function DealForm({
  deal,
  mode,
  isSaving,
  error,
  onCancel,
  onSubmit,
}: Readonly<{
  deal?: Deal;
  mode: "create" | "edit";
  isSaving: boolean;
  error: string | null;
  onCancel?: () => void;
  onSubmit: (input: DealInput) => Promise<void>;
}>) {
  const [values, setValues] = useState<DealFormValues>(() =>
    deal ? formValuesFromDeal(deal) : EMPTY_FORM,
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  function updateField(field: keyof DealFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      (mode === "create" &&
        (values.dealCode.trim().length === 0 ||
          values.dealCode.trim().length > 50 ||
          !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$/.test(
            values.dealCode.trim(),
          ))) ||
      values.title.trim().length === 0 ||
      values.title.trim().length > 160
    ) {
      setValidationError(
        mode === "create"
          ? "Enter a valid deal reference (letters, numbers, . _ / -; up to 50 characters) and a title (up to 160 characters)."
          : "Enter a deal title up to 160 characters.",
      );
      return;
    }

    setValidationError(null);
    await onSubmit(toDealInput(values, mode));
  }

  return (
    <form className="deal-form" onSubmit={handleSubmit} aria-busy={isSaving}>
      {mode === "create" ? (
        <div className="form-field">
          <label htmlFor="deal-code">Deal reference</label>
          <input
            id="deal-code"
            name="dealCode"
            value={values.dealCode}
            maxLength={50}
            required
            disabled={isSaving}
            onChange={(event) => updateField("dealCode", event.target.value)}
          />
        </div>
      ) : (
        <p className="deal-reference">
          Reference <strong>{deal?.dealCode}</strong> · cannot be changed
        </p>
      )}

      <div className="deal-form-grid">
        {EDITABLE_TEXT_FIELDS.map(([field, label, maxLength]) => (
          <div className="form-field" key={field}>
            <label htmlFor={`deal-${field}`}>{label}</label>
            <input
              id={`deal-${field}`}
              name={field}
              value={values[field]}
              maxLength={maxLength}
              required={field === "title"}
              disabled={isSaving}
              onChange={(event) =>
                updateField(field, event.target.value)
              }
            />
          </div>
        ))}
        <div className="form-field">
          <label htmlFor="deal-expected-close">Expected close date</label>
          <input
            id="deal-expected-close"
            name="expectedCloseDate"
            type="date"
            value={values.expectedCloseDate}
            disabled={isSaving}
            onChange={(event) =>
              updateField("expectedCloseDate", event.target.value)
            }
          />
        </div>
        <div className="form-field deal-form-notes">
          <label htmlFor="deal-notes">Notes</label>
          <textarea
            id="deal-notes"
            name="notes"
            value={values.notes}
            maxLength={4000}
            rows={4}
            disabled={isSaving}
            onChange={(event) => updateField("notes", event.target.value)}
          />
        </div>
      </div>

      {(validationError || error) && (
        <p className="form-feedback form-feedback-error" role="alert">
          {validationError || error}
        </p>
      )}
      <div className="deal-form-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={isSaving}
        >
          {isSaving
            ? mode === "create"
              ? "Creating deal…"
              : "Saving changes…"
            : mode === "create"
              ? "Create deal"
              : "Save changes"}
        </button>
        {onCancel && (
          <button
            className="button button-secondary"
            type="button"
            disabled={isSaving}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function DealDetails({
  deal,
  canEdit,
  canArchive,
  isSaving,
  error,
  onClose,
  onUpdate,
  onStatusChange,
}: Readonly<{
  deal: Deal;
  canEdit: boolean;
  canArchive: boolean;
  isSaving: boolean;
  error: string | null;
  onClose: () => void;
  onUpdate: (input: DealInput) => Promise<void>;
  onStatusChange: (status: DealStatus, reason?: string) => Promise<void>;
}>) {
  const [isEditing, setIsEditing] = useState(false);
  const [nextStatus, setNextStatus] = useState<DealStatus | "">("");
  const [lossReason, setLossReason] = useState("");
  const availableStatuses = getAvailableDealStatuses(deal.status, canArchive);
  const selectedNextStatus = nextStatus !== "" &&
    availableStatuses.includes(nextStatus)
    ? nextStatus
    : availableStatuses[0] || "";
  const requiresLossReason = selectedNextStatus === "lost";

  const archived = deal.status === "archived";

  return (
    <section className="deal-detail-card" aria-labelledby="deal-detail-title">
      <div className="deal-detail-heading">
        <div>
          <p className="eyebrow">Deal details</p>
          <h2 id="deal-detail-title">{deal.title}</h2>
        </div>
        <button
          className="header-action"
          type="button"
          onClick={onClose}
          aria-label="Close deal details"
        >
          Close
        </button>
      </div>

      <div className="deal-detail-meta">
        <span className={`deal-status-pill status-${deal.status}`}>
          {STATUS_LABELS[deal.status]}
        </span>
        <span>Ref. {deal.dealCode}</span>
      </div>

      {error && !isEditing && (
        <p className="form-feedback form-feedback-error" role="alert">
          {error}
        </p>
      )}

      {isEditing ? (
        <DealForm
          key={`${deal.id}-edit`}
          deal={deal}
          mode="edit"
          isSaving={isSaving}
          error={error}
          onCancel={() => setIsEditing(false)}
          onSubmit={onUpdate}
        />
      ) : (
        <>
          <dl className="deal-detail-list">
            <div>
              <dt>Property reference</dt>
              <dd>{deal.propertyReference || "Not set"}</dd>
            </div>
            <div>
              <dt>Property address</dt>
              <dd>{deal.propertyAddress || "Not set"}</dd>
            </div>
            <div>
              <dt>Transaction type</dt>
              <dd>{deal.transactionType || "Not set"}</dd>
            </div>
            <div>
              <dt>Client</dt>
              <dd>{deal.clientName || "Not set"}</dd>
            </div>
            <div>
              <dt>Expected close</dt>
              <dd>{formatDate(deal.expectedCloseDate)}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{deal.source || "Not set"}</dd>
            </div>
            <div className="deal-detail-notes">
              <dt>Notes</dt>
              <dd>{deal.notes || "No notes"}</dd>
            </div>
          </dl>

          {canEdit && !archived && (
            <button
              className="button button-secondary"
              type="button"
              disabled={isSaving}
              onClick={() => setIsEditing(true)}
            >
              Edit deal
            </button>
          )}

          {canEdit && availableStatuses.length > 0 && (
            <form
              className="deal-status-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (selectedNextStatus) {
                  const reason = requiresLossReason
                    ? lossReason.trim()
                    : undefined;
                  if (!requiresLossReason || reason) {
                    void onStatusChange(selectedNextStatus, reason);
                  }
                }
              }}
            >
              <div className="form-field">
                <label htmlFor="deal-next-status">Change status</label>
                <select
                  id="deal-next-status"
                  value={selectedNextStatus}
                  disabled={isSaving}
                  onChange={(event) => {
                    const status = event.target.value as DealStatus;
                    setNextStatus(status);
                    if (status !== "lost") {
                      setLossReason("");
                    }
                  }}
                >
                  {availableStatuses.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
              {requiresLossReason && (
                <div className="form-field">
                  <label htmlFor="deal-loss-reason">Reason for loss</label>
                  <textarea
                    id="deal-loss-reason"
                    name="lossReason"
                    value={lossReason}
                    maxLength={1000}
                    rows={3}
                    required
                    disabled={isSaving}
                    aria-describedby="deal-loss-reason-help"
                    onChange={(event) => setLossReason(event.target.value)}
                  />
                  <p id="deal-loss-reason-help">
                    A reason is required to mark this deal as lost.
                  </p>
                </div>
              )}
              <button
                className="button button-secondary"
                type="submit"
                disabled={
                  isSaving ||
                  !selectedNextStatus ||
                  (requiresLossReason && lossReason.trim().length === 0)
                }
              >
                Update status
              </button>
            </form>
          )}
          {deal.statusHistory.length > 0 && (
            <div className="deal-history">
              <h3>Status history</h3>
              <ol>
                {deal.statusHistory.map((entry, index) => (
                  <li key={`${entry.toStatus}-${entry.changedAt || index}`}>
                    <span>
                      {entry.fromStatus
                        ? `${STATUS_LABELS[entry.fromStatus]} → `
                        : ""}
                      {STATUS_LABELS[entry.toStatus]}
                    </span>
                    {entry.reason && <p>{entry.reason}</p>}
                    <time dateTime={entry.changedAt || undefined}>
                      {formatDate(entry.changedAt)}
                    </time>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function isWorkspaceEditor(role: string | undefined): boolean {
  return [
    "brokerage_owner",
    "brokerage_admin",
    "team_manager",
    "agent",
  ].includes(role || "");
}

export function DealsPage() {
  const {
    status: authStatus,
    sessionError,
    restoreSession,
  } = useAuth();
  const {
    status: workspaceStatus,
    selectedWorkspace,
    selectedWorkspaceId,
    workspaces,
    refreshWorkspaces,
  } = useWorkspace();

  if (authStatus === "checking") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">Deals</p>
        <h1>Checking your session</h1>
        <p>One moment while we securely confirm your sign-in.</p>
      </section>
    );
  }

  if (authStatus === "unavailable") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">Deals</p>
        <h1>We couldn&apos;t confirm your session.</h1>
        <p role="alert">{sessionError}</p>
        <button
          className="button button-primary"
          type="button"
          onClick={() => void restoreSession()}
        >
          Retry session check
        </button>
      </section>
    );
  }

  if (authStatus !== "authenticated") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">Deals</p>
        <h1>Sign in to view your deals.</h1>
        <p>Deal data is available only to authenticated workspace members.</p>
        <Link className="button button-primary" href="/login">
          Go to sign in
        </Link>
      </section>
    );
  }

  if (workspaceStatus === "loading" || workspaceStatus === "idle") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">Deals</p>
        <h1>Loading your workspace</h1>
        <p>Checking your active workspace membership.</p>
      </section>
    );
  }

  if (workspaceStatus === "error") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">Deals</p>
        <h1>Workspace details are unavailable.</h1>
        <p role="alert">
          {workspaceStatus === "error"
            ? "We could not confirm access to this workspace."
            : "Return to the workspace screen and choose an active workspace."}
        </p>
        <div className="workspace-form-actions">
          <button
            className="button button-primary"
            type="button"
            onClick={() => void refreshWorkspaces()}
          >
            Retry workspace check
          </button>
          <Link className="button button-secondary" href="/">
            Return to workspace
          </Link>
        </div>
      </section>
    );
  }

  if (!selectedWorkspace || !selectedWorkspaceId) {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">Deals</p>
        <h1>Select a workspace to continue.</h1>
        <p>Deal records are shown for one active workspace at a time.</p>
        <Link className="button button-primary" href="/">
          Choose workspace
        </Link>
      </section>
    );
  }

  const membershipRole = workspaces.find(
    (entry) => entry.workspace.id === selectedWorkspaceId,
  )?.membership.role;

  return (
    <DealsWorkspace
      key={selectedWorkspaceId}
      workspaceId={selectedWorkspaceId}
      workspaceName={selectedWorkspace.name}
      membershipRole={membershipRole}
      restoreSession={restoreSession}
    />
  );
}

function DealsWorkspace({
  workspaceId,
  workspaceName,
  membershipRole,
  restoreSession,
}: Readonly<{
  workspaceId: string;
  workspaceName: string;
  membershipRole?: string;
  restoreSession: () => Promise<void>;
}>) {
  const [listState, dispatch] = useReducer(
    dealListReducer,
    initialDealListState,
  );
  const [filters, setFilters] = useState<DealListOptions>({
    page: 1,
    limit: 20,
  });
  const [searchDraft, setSearchDraft] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Deal | null>(null);
  const [detailStatus, setDetailStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [detailError, setDetailError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const listRequestId = useRef(0);
  const detailRequestId = useRef(0);
  const mutationRequestId = useRef(0);
  const canEdit = isWorkspaceEditor(membershipRole);
  const canArchive =
    membershipRole === "brokerage_owner" ||
    membershipRole === "brokerage_admin";
  const isMutating = isCreating || isUpdating || isChangingStatus;

  useEffect(
    () => () => {
      listRequestId.current += 1;
      detailRequestId.current += 1;
      mutationRequestId.current += 1;
    },
    [],
  );

  useEffect(() => {
    const requestId = ++listRequestId.current;
    dispatch({ type: "load-start", workspaceId, requestId });

    async function load() {
      try {
        const result = await dealApi.listDeals(workspaceId, filters);
        if (listRequestId.current !== requestId) {
          return;
        }
        dispatch({
          type: "load-success",
          workspaceId,
          requestId,
          result,
        });
      } catch (error) {
        if (listRequestId.current !== requestId) {
          return;
        }
        dispatch({
          type: "load-error",
          workspaceId,
          requestId,
          message: getErrorMessage(
            error,
            "We could not load deals. Check your connection and retry.",
          ),
        });
        if (isSessionExpired(error)) {
          await restoreSession();
        }
      }
    }

    void load();
    return () => {
      if (listRequestId.current === requestId) {
        listRequestId.current += 1;
      }
    };
  }, [filters, refreshVersion, restoreSession, workspaceId]);

  const loadDealDetails = useCallback(
    async (dealId: string) => {
      const requestId = ++detailRequestId.current;
      setSelectedDealId(dealId);
      setDetail(null);
      setDetailError(null);
      setDetailStatus("loading");

      try {
        const loadedDeal = await dealApi.getDeal(workspaceId, dealId);
        if (detailRequestId.current !== requestId) {
          return;
        }
        setDetail(loadedDeal);
        setDetailStatus("ready");
      } catch (error) {
        if (detailRequestId.current !== requestId) {
          return;
        }
        setDetailError(
          getErrorMessage(
            error,
            "We could not load this deal. Close the details and retry.",
          ),
        );
        setDetailStatus("error");
        if (isSessionExpired(error)) {
          await restoreSession();
        }
      }
    },
    [restoreSession, workspaceId],
  );

  function closeDetails() {
    detailRequestId.current += 1;
    setSelectedDealId(null);
    setDetail(null);
    setDetailError(null);
    setDetailStatus("idle");
  }

  async function handleCreate(input: DealInput) {
    const operationId = ++mutationRequestId.current;
    setIsCreating(true);
    setMutationError(null);
    try {
      if (
        typeof input.dealCode !== "string" ||
        typeof input.title !== "string"
      ) {
        setMutationError("Enter a deal reference and title to continue.");
        return;
      }
      const createInput: CreateDealInput = {
        ...input,
        dealCode: input.dealCode,
        title: input.title,
      };
      const createdDeal = await dealApi.createDeal(workspaceId, createInput);
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setFilters({ page: 1, limit: 20 });
      setSearchDraft("");
      setShowCreateForm(false);
      setRefreshVersion((version) => version + 1);
      await loadDealDetails(createdDeal.id);
    } catch (error) {
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setMutationError(
        getErrorMessage(
          error,
          "We could not create the deal. Check the fields and try again.",
        ),
      );
      if (isSessionExpired(error)) {
        await restoreSession();
      }
    } finally {
      if (mutationRequestId.current === operationId) {
        setIsCreating(false);
      }
    }
  }

  async function handleUpdate(input: DealInput) {
    if (!selectedDealId) {
      return;
    }
    if (typeof input.title !== "string") {
      setDetailError("Enter a deal title to continue.");
      return;
    }
    const dealId = selectedDealId;
    const operationId = ++mutationRequestId.current;
    setIsUpdating(true);
    setMutationError(null);
    setDetailError(null);
    try {
      const updateInput: UpdateDealInput = {
        ...input,
        title: input.title,
      };
      await dealApi.updateDeal(workspaceId, dealId, updateInput);
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setRefreshVersion((version) => version + 1);
      await loadDealDetails(dealId);
      setMutationError(null);
    } catch (error) {
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setDetailError(
        getErrorMessage(
          error,
          "We could not save the deal. Check the fields and try again.",
        ),
      );
      if (isSessionExpired(error)) {
        await restoreSession();
      }
    } finally {
      if (mutationRequestId.current === operationId) {
        setIsUpdating(false);
      }
    }
  }

  async function handleStatusChange(status: DealStatus, reason?: string) {
    if (!selectedDealId) {
      return;
    }
    const dealId = selectedDealId;
    const operationId = ++mutationRequestId.current;
    setIsChangingStatus(true);
    setDetailError(null);
    try {
      await dealApi.changeDealStatus(workspaceId, dealId, status, reason);
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setRefreshVersion((version) => version + 1);
      await loadDealDetails(dealId);
    } catch (error) {
      if (mutationRequestId.current !== operationId) {
        return;
      }
      setDetailError(
        getErrorMessage(
          error,
          "We could not change the deal status. Reload the deal and retry.",
        ),
      );
      if (isSessionExpired(error)) {
        await restoreSession();
      }
    } finally {
      if (mutationRequestId.current === operationId) {
        setIsChangingStatus(false);
      }
    }
  }

  return (
    <div className="deals-page">
      <header className="deals-page-heading">
        <div>
          <p className="eyebrow">Workspace deals</p>
          <h1>Deals</h1>
          <p className="deals-workspace-name">{workspaceName}</p>
        </div>
        <div className="deals-heading-actions">
          <Link className="button button-secondary" href="/">
            Switch workspace
          </Link>
          {canEdit && (
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                setMutationError(null);
                setShowCreateForm((showing) => !showing);
              }}
            >
              {showCreateForm ? "Close form" : "Create deal"}
            </button>
          )}
        </div>
      </header>

      {showCreateForm && canEdit && (
        <section className="deal-create-card" aria-labelledby="create-deal-title">
          <div className="deals-section-heading">
            <div>
              <p className="eyebrow">New record</p>
              <h2 id="create-deal-title">Create a deal</h2>
            </div>
          </div>
          <DealForm
            mode="create"
            isSaving={isCreating}
            error={mutationError}
            onCancel={() => setShowCreateForm(false)}
            onSubmit={handleCreate}
          />
        </section>
      )}

      {!canEdit && (
        <p className="deals-readonly-note" role="note">
          Your workspace role can view deals but cannot create or change them.
        </p>
      )}

      <section className="deals-content" aria-labelledby="deals-list-title">
        <div className="deals-section-heading">
          <div>
            <p className="eyebrow">Workspace records</p>
            <h2 id="deals-list-title">Deal pipeline</h2>
          </div>
          {listState.pagination && (
            <span className="deals-count">
              {listState.pagination.total}{" "}
              {listState.pagination.total === 1 ? "deal" : "deals"}
            </span>
          )}
        </div>

        <div className="deal-filter-bar">
          <form
            className="deal-search-form"
            onSubmit={(event) => {
              event.preventDefault();
              setFilters((current) => ({
                ...current,
                page: 1,
                ...(searchDraft.trim()
                  ? { q: searchDraft.trim() }
                  : { q: undefined }),
              }));
            }}
          >
            <label className="visually-hidden" htmlFor="deal-search">
              Search deals
            </label>
            <input
              id="deal-search"
              type="search"
              value={searchDraft}
              maxLength={100}
              placeholder="Search reference, title, property, client"
              onChange={(event) => setSearchDraft(event.target.value)}
            />
            <button className="button button-secondary" type="submit">
              Search
            </button>
          </form>
          <div className="form-field deal-status-filter">
            <label htmlFor="deal-filter-status">Status</label>
            <select
              id="deal-filter-status"
              value={filters.status || ""}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  page: 1,
                  ...(event.target.value
                    ? { status: event.target.value as DealStatus }
                    : { status: undefined }),
                }))
              }
            >
              {DEAL_STATUS_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {listState.status === "loading" && (
          <p className="deals-inline-status" role="status">
            Loading deals…
          </p>
        )}
        {listState.status === "error" && (
          <div className="deals-state-panel">
            <p className="form-feedback form-feedback-error" role="alert">
              {listState.error}
            </p>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setRefreshVersion((version) => version + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {listState.status === "ready" && listState.deals.length === 0 && (
          <div className="deals-state-panel">
            <h3>
              {filters.q || filters.status
                ? "No deals match these filters."
                : "No deals in this workspace yet."}
            </h3>
            <p>
              {filters.q || filters.status
                ? "Try another search or status filter."
                : "Create a deal to start organizing this workspace pipeline."}
            </p>
            {!filters.q && !filters.status && canEdit && (
              <button
                className="button button-primary"
                type="button"
                onClick={() => setShowCreateForm(true)}
              >
                Create first deal
              </button>
            )}
          </div>
        )}
        {listState.deals.length > 0 && (
          <div className="deals-list" aria-busy={listState.status === "loading"}>
            {listState.deals.map((deal) => (
              <article className="deal-list-card" key={deal.id}>
                <div className="deal-list-primary">
                  <p className="deal-list-reference">{deal.dealCode}</p>
                  <h3>{deal.title}</h3>
                  <p>{deal.propertyAddress || deal.propertyReference || "Property details not set"}</p>
                </div>
                <div className="deal-list-secondary">
                  <span className={`deal-status-pill status-${deal.status}`}>
                    {STATUS_LABELS[deal.status]}
                  </span>
                  <span className="deal-list-date">
                    Expected {formatDate(deal.expectedCloseDate)}
                  </span>
                </div>
                <button
                  className="header-action deal-view-action"
                  type="button"
                  disabled={isMutating}
                  onClick={() => void loadDealDetails(deal.id)}
                >
                  View details
                </button>
              </article>
            ))}
          </div>
        )}

        {listState.pagination && listState.pagination.totalPages > 1 && (
          <nav className="deal-pagination" aria-label="Deal pages">
            <button
              className="button button-secondary"
              type="button"
              disabled={filters.page === 1 || listState.status === "loading"}
              onClick={() =>
                setFilters((current) => ({
                  ...current,
                  page: Math.max(1, (current.page || 1) - 1),
                }))
              }
            >
              Previous
            </button>
            <span>
              Page {listState.pagination.page} of {listState.pagination.totalPages}
            </span>
            <button
              className="button button-secondary"
              type="button"
              disabled={
                listState.pagination.page >= listState.pagination.totalPages ||
                listState.pagination.page * listState.pagination.limit >
                  MAX_DEAL_OFFSET ||
                listState.status === "loading"
              }
              onClick={() =>
                setFilters((current) => ({
                  ...current,
                  page: (current.page || 1) + 1,
                }))
              }
            >
              Next
            </button>
          </nav>
        )}
      </section>

      {selectedDealId && (
        <div className="deal-detail-region">
          {detailStatus === "loading" && (
            <section className="deal-detail-card" role="status">
              Loading deal details…
            </section>
          )}
          {detailStatus === "error" && (
            <section className="deal-detail-card">
              <p className="form-feedback form-feedback-error" role="alert">
                {detailError}
              </p>
              <div className="deal-form-actions">
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => void loadDealDetails(selectedDealId)}
                >
                  Retry
                </button>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={closeDetails}
                >
                  Close
                </button>
              </div>
            </section>
          )}
          {detailStatus === "ready" && detail && (
            <DealDetails
              key={`${detail.id}-${detail.updatedAt || ""}`}
              deal={detail}
              canEdit={canEdit}
              canArchive={canArchive}
              isSaving={isUpdating || isChangingStatus}
              error={detailError}
              onClose={closeDetails}
              onUpdate={handleUpdate}
              onStatusChange={handleStatusChange}
            />
          )}
        </div>
      )}
    </div>
  );
}
