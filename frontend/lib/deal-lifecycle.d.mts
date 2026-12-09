export type DealStatus =
  | "prospecting"
  | "qualified"
  | "negotiation"
  | "closed"
  | "lost"
  | "archived";

export const DEAL_STATUSES: readonly DealStatus[];
export const DEAL_STATUS_TRANSITIONS: Readonly<
  Record<DealStatus, readonly DealStatus[]>
>;

export function getAvailableDealStatuses(
  status: DealStatus,
  canArchive: boolean,
): DealStatus[];
