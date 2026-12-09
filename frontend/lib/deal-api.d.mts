import type { DealStatus } from "./deal-lifecycle.mjs";

export type DealStatusHistoryEntry = Readonly<{
  fromStatus: DealStatus | null;
  toStatus: DealStatus;
  changedBy: string | null;
  changedAt: string | null;
  reason: string | null;
}>;

export type Deal = Readonly<{
  id: string;
  workspaceId: string;
  dealCode: string;
  title: string;
  propertyReference: string | null;
  propertyAddress: string | null;
  transactionType: string | null;
  clientName: string | null;
  assignedAgentId: string | null;
  expectedCloseDate: string | null;
  closedAt: string | null;
  status: DealStatus;
  statusHistory: DealStatusHistoryEntry[];
  archivedAt: string | null;
  archivedBy: string | null;
  source: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}>;

export type DealInput = Readonly<{
  dealCode?: string;
  title?: string;
  propertyReference?: string | null;
  propertyAddress?: string | null;
  transactionType?: string | null;
  clientName?: string | null;
  expectedCloseDate?: string | null;
  source?: string | null;
  notes?: string | null;
}>;

export type CreateDealInput = DealInput &
  Readonly<{ dealCode: string; title: string }>;

export type UpdateDealInput = Omit<DealInput, "dealCode"> &
  Readonly<{ title: string }>;

export type DealPagination = Readonly<{
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}>;

export type DealListResult = Readonly<{
  deals: Deal[];
  pagination: DealPagination;
}>;

export type DealListOptions = Readonly<{
  page?: number;
  limit?: number;
  status?: DealStatus;
  q?: string;
  assignedAgentId?: string;
}>;

type ApiClient = Readonly<{
  request: (path: string, options?: RequestInit) => Promise<unknown>;
  post: (path: string, body: unknown) => Promise<unknown>;
}>;

export function createDealApi(client?: ApiClient): Readonly<{
  listDeals: (
    workspaceId: string,
    options?: DealListOptions,
  ) => Promise<DealListResult>;
  getDeal: (workspaceId: string, dealId: string) => Promise<Deal>;
  createDeal: (workspaceId: string, input: CreateDealInput) => Promise<Deal>;
  updateDeal: (
    workspaceId: string,
    dealId: string,
    input: UpdateDealInput,
  ) => Promise<Deal>;
  changeDealStatus: (
    workspaceId: string,
    dealId: string,
    status: DealStatus,
    reason?: string,
  ) => Promise<Deal>;
}>;

export const dealApi: ReturnType<typeof createDealApi>;
