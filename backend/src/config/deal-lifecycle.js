const DEAL_STATUSES = Object.freeze({
  PROSPECTING: 'prospecting',
  QUALIFIED: 'qualified',
  NEGOTIATION: 'negotiation',
  CLOSED: 'closed',
  LOST: 'lost',
  ARCHIVED: 'archived',
});

const DEAL_STATUS_VALUES = Object.freeze(Object.values(DEAL_STATUSES));

const DEAL_STATUS_TRANSITIONS = Object.freeze({
  [DEAL_STATUSES.PROSPECTING]: Object.freeze([
    DEAL_STATUSES.QUALIFIED,
    DEAL_STATUSES.LOST,
    DEAL_STATUSES.ARCHIVED,
  ]),
  [DEAL_STATUSES.QUALIFIED]: Object.freeze([
    DEAL_STATUSES.NEGOTIATION,
    DEAL_STATUSES.LOST,
    DEAL_STATUSES.ARCHIVED,
  ]),
  [DEAL_STATUSES.NEGOTIATION]: Object.freeze([
    DEAL_STATUSES.CLOSED,
    DEAL_STATUSES.LOST,
    DEAL_STATUSES.ARCHIVED,
  ]),
  [DEAL_STATUSES.CLOSED]: Object.freeze([DEAL_STATUSES.ARCHIVED]),
  [DEAL_STATUSES.LOST]: Object.freeze([DEAL_STATUSES.ARCHIVED]),
  [DEAL_STATUSES.ARCHIVED]: Object.freeze([]),
});

function isDealStatus(status) {
  return DEAL_STATUS_VALUES.includes(status);
}

function canTransitionDealStatus(fromStatus, toStatus) {
  return (
    isDealStatus(fromStatus) &&
    isDealStatus(toStatus) &&
    DEAL_STATUS_TRANSITIONS[fromStatus].includes(toStatus)
  );
}

module.exports = {
  DEAL_STATUSES,
  DEAL_STATUS_TRANSITIONS,
  DEAL_STATUS_VALUES,
  canTransitionDealStatus,
  isDealStatus,
};
