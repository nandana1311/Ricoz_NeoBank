const COMMISSION_STATUSES = Object.freeze({
  PROVISIONAL: 'provisional',
  CONFIRMED: 'confirmed',
  SUPERSEDED: 'superseded',
});

const COMMISSION_STATUS_VALUES = Object.freeze(
  Object.values(COMMISSION_STATUSES),
);

const COMMISSION_STATUS_TRANSITIONS = Object.freeze({
  [COMMISSION_STATUSES.PROVISIONAL]: Object.freeze([
    COMMISSION_STATUSES.CONFIRMED,
    COMMISSION_STATUSES.SUPERSEDED,
  ]),
  [COMMISSION_STATUSES.CONFIRMED]: Object.freeze([
    COMMISSION_STATUSES.SUPERSEDED,
  ]),
  [COMMISSION_STATUSES.SUPERSEDED]: Object.freeze([]),
});

function isCommissionStatus(status) {
  return COMMISSION_STATUS_VALUES.includes(status);
}

function canTransitionCommissionStatus(fromStatus, toStatus) {
  return (
    isCommissionStatus(fromStatus) &&
    isCommissionStatus(toStatus) &&
    COMMISSION_STATUS_TRANSITIONS[fromStatus].includes(toStatus)
  );
}

module.exports = {
  COMMISSION_STATUSES,
  COMMISSION_STATUS_TRANSITIONS,
  COMMISSION_STATUS_VALUES,
  canTransitionCommissionStatus,
  isCommissionStatus,
};
