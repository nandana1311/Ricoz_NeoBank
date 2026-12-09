const mongoose = require('mongoose');
const {
  COMMISSION_STATUS_VALUES,
  COMMISSION_STATUSES,
} = require('../config/commission-lifecycle');
const {
  CURRENCY,
  PERCENTAGE_FACTOR,
  calculatePercentageAmount,
  parseMoney,
  parsePercentage,
} = require('../utils/commission-money');

const { Schema } = mongoose;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const statusHistorySchema = new Schema(
  {
    fromStatus: {
      type: String,
      enum: [...COMMISSION_STATUS_VALUES, null],
      default: null,
    },
    toStatus: {
      type: String,
      enum: COMMISSION_STATUS_VALUES,
      required: true,
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    changedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
  },
  { _id: false },
);

const splitSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    membershipId: {
      type: Schema.Types.ObjectId,
      ref: 'Membership',
      required: true,
      immutable: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      default: undefined,
      validate: {
        validator: (value) => value === undefined || parseMoney(value.toString()) !== null,
        message: 'Split amount is invalid.',
      },
    },
    percentage: {
      type: Schema.Types.Decimal128,
      default: undefined,
      validate: {
        validator: (value) =>
          value === undefined ||
          (() => {
            const units = parsePercentage(value.toString());
            return units !== null && units <= 100n * PERCENTAGE_FACTOR;
          })(),
        message: 'Split percentage is invalid.',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const commissionArrangementSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      immutable: true,
    },
    dealId: {
      type: Schema.Types.ObjectId,
      ref: 'Deal',
      required: true,
      immutable: true,
    },
    arrangementId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
      immutable: true,
    },
    isCurrent: {
      type: Boolean,
      required: true,
      default: true,
    },
    previousVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'CommissionArrangement',
      default: null,
      immutable: true,
    },
    supersededBy: {
      type: Schema.Types.ObjectId,
      ref: 'CommissionArrangement',
      default: null,
    },
    status: {
      type: String,
      required: true,
      enum: COMMISSION_STATUS_VALUES,
      default: COMMISSION_STATUSES.PROVISIONAL,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    method: {
      type: String,
      required: true,
      enum: ['fixed', 'percentage'],
      immutable: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: true,
      immutable: true,
      validate: {
        validator: (value) => parseMoney(value.toString()) !== null,
        message: 'Commission amount is invalid.',
      },
    },
    currency: {
      type: String,
      required: true,
      enum: [CURRENCY],
      immutable: true,
    },
    percentageBaseDescription: {
      type: String,
      default: null,
      trim: true,
      maxlength: 160,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          !CONTROL_CHARACTERS.test(value),
        message: 'Percentage base description is invalid.',
      },
      immutable: true,
    },
    percentageBaseAmount: {
      type: Schema.Types.Decimal128,
      default: null,
      immutable: true,
      validate: {
        validator: (value) => value === null || parseMoney(value.toString()) !== null,
        message: 'Percentage base amount is invalid.',
      },
    },
    percentageRate: {
      type: Schema.Types.Decimal128,
      default: null,
      immutable: true,
      validate: {
        validator: (value) =>
          value === null || parsePercentage(value.toString()) !== null,
        message: 'Percentage rate is invalid.',
      },
    },
    splitMethod: {
      type: String,
      default: null,
      enum: ['fixed_amount', 'percentage', null],
      immutable: true,
    },
    splits: {
      type: [splitSchema],
      default: [],
      immutable: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length <= 100,
        message: 'A commission arrangement cannot have more than 100 splits.',
      },
    },
    amendmentReason: {
      type: String,
      default: null,
      maxlength: 1000,
      validate: {
        validator: (value) =>
          value === null ||
          value === undefined ||
          !CONTROL_CHARACTERS.test(value),
        message: 'Amendment reason is invalid.',
      },
      immutable: true,
    },
    supersededAt: {
      type: Date,
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    confirmedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    paymentVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
  },
  {
    strict: 'throw',
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_document, result) {
        for (const field of [
          'amount',
          'percentageBaseAmount',
          'percentageRate',
        ]) {
          if (result[field] !== null && result[field] !== undefined) {
            result[field] = result[field].toString();
          }
        }
        result.splits = (result.splits || []).map((split) => ({
          ...split,
          amount: split.amount ? split.amount.toString() : undefined,
          percentage: split.percentage
            ? split.percentage.toString()
            : undefined,
        }));
        return result;
      },
    },
  },
);

commissionArrangementSchema.pre('validate', function validateCommissionShape() {
  const amountUnits =
    this.amount === null || this.amount === undefined
      ? null
      : parseMoney(this.amount.toString());
  if (
    this.method === 'fixed' &&
    (this.percentageBaseDescription ||
      this.percentageBaseAmount !== null ||
      this.percentageRate !== null)
  ) {
    this.invalidate('method', 'Fixed arrangements cannot contain a percentage base.');
  }
  if (
    this.method === 'percentage' &&
    (!this.percentageBaseDescription ||
      this.percentageBaseAmount === null ||
      this.percentageRate === null)
  ) {
    this.invalidate('method', 'Percentage arrangements require an explicit base and rate.');
  }
  if (this.method === 'percentage' && amountUnits !== null) {
    const baseUnits =
      this.percentageBaseAmount === null
        ? null
        : parseMoney(this.percentageBaseAmount.toString());
    const rateUnits =
      this.percentageRate === null
        ? null
        : parsePercentage(this.percentageRate.toString());
    if (
      baseUnits === null ||
      rateUnits === null ||
      calculatePercentageAmount(baseUnits, rateUnits) !== amountUnits
    ) {
      this.invalidate('amount', 'Percentage commission amount does not match its explicit base and rate.');
    }
  }
  if (this.splits.length === 0 && this.splitMethod !== null) {
    this.invalidate('splitMethod', 'A split method requires at least one split.');
  }
  if (this.splits.length > 0 && this.splitMethod === null) {
    this.invalidate('splitMethod', 'Splits require a split method.');
  }
  const seenParticipants = new Set();
  let fixedSplitTotal = 0n;
  let percentageSplitTotal = 0n;
  for (const split of this.splits) {
    const userId =
      split.userId && typeof split.userId.toHexString === 'function'
        ? split.userId.toHexString()
        : String(split.userId || '');
    if (!userId || seenParticipants.has(userId)) {
      this.invalidate('splits', 'Split participants must be unique.');
    }
    seenParticipants.add(userId);

    if (
      this.splitMethod === 'fixed_amount' &&
      (!split.amount || split.percentage)
    ) {
      this.invalidate('splits', 'Fixed splits require amounts only.');
    }
    if (
      this.splitMethod === 'percentage' &&
      (!split.percentage || split.amount)
    ) {
      this.invalidate('splits', 'Percentage splits require percentages only.');
    }
    if (this.splitMethod === 'fixed_amount' && split.amount) {
      const units = parseMoney(split.amount.toString());
      if (units !== null) {
        fixedSplitTotal += units;
      }
    }
    if (this.splitMethod === 'percentage' && split.percentage) {
      const units = parsePercentage(split.percentage.toString());
      if (units !== null) {
        percentageSplitTotal += units;
      }
    }
  }
  if (this.status === COMMISSION_STATUSES.CONFIRMED) {
    const totalsMatch =
      this.splits.length > 0 &&
      ((this.splitMethod === 'fixed_amount' &&
        amountUnits !== null &&
        fixedSplitTotal === amountUnits) ||
        (this.splitMethod === 'percentage' &&
          percentageSplitTotal === 100n * PERCENTAGE_FACTOR));
    if (!totalsMatch) {
      this.invalidate('splits', 'Confirmed commission splits must match the commission total.');
    }
    if (!(this.confirmedAt instanceof Date) || !this.confirmedBy) {
      this.invalidate('confirmedAt', 'Confirmed commissions require confirmation metadata.');
    }
  }
  if (
    this.status === COMMISSION_STATUSES.SUPERSEDED &&
    (this.isCurrent || !this.supersededBy || !(this.supersededAt instanceof Date))
  ) {
    this.invalidate('isCurrent', 'Superseded commissions must not be current.');
  }
  if (
    this.status === COMMISSION_STATUSES.PROVISIONAL &&
    (!this.isCurrent || this.confirmedAt || this.confirmedBy)
  ) {
    this.invalidate('status', 'Provisional commissions must be current and unconfirmed.');
  }
});

commissionArrangementSchema.index(
  { workspaceId: 1, dealId: 1, version: 1 },
  { unique: true, name: 'uniq_commission_deal_version' },
);
commissionArrangementSchema.index(
  { workspaceId: 1, dealId: 1, isCurrent: 1 },
  {
    unique: true,
    name: 'uniq_commission_current_per_deal',
    partialFilterExpression: { isCurrent: true },
  },
);
commissionArrangementSchema.index(
  { workspaceId: 1, isCurrent: 1, status: 1, updatedAt: -1, _id: -1 },
  { name: 'commission_workspace_current_status_updated' },
);
commissionArrangementSchema.index(
  { workspaceId: 1, arrangementId: 1, version: -1 },
  { name: 'commission_workspace_arrangement_version' },
);

module.exports =
  mongoose.models.CommissionArrangement ||
  mongoose.model('CommissionArrangement', commissionArrangementSchema);
