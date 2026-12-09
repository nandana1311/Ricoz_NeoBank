export const DEAL_STATUSES = Object.freeze([
  "prospecting",
  "qualified",
  "negotiation",
  "closed",
  "lost",
  "archived",
]);

export const DEAL_STATUS_TRANSITIONS = Object.freeze({
  prospecting: Object.freeze(["qualified", "lost", "archived"]),
  qualified: Object.freeze(["negotiation", "lost", "archived"]),
  negotiation: Object.freeze(["closed", "lost", "archived"]),
  closed: Object.freeze(["archived"]),
  lost: Object.freeze(["archived"]),
  archived: Object.freeze([]),
});

export function getAvailableDealStatuses(status, canArchive) {
  const transitions = DEAL_STATUS_TRANSITIONS[status];
  if (!transitions) {
    return [];
  }
  return canArchive
    ? [...transitions]
    : transitions.filter((nextStatus) => nextStatus !== "archived");
}
