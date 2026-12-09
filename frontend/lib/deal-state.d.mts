import type { Deal, DealListResult } from "./deal-api.mjs";

export type DealListState = Readonly<{
  workspaceId: string | null;
  requestId: number;
  status: "idle" | "loading" | "ready" | "error";
  deals: Deal[];
  pagination: DealListResult["pagination"] | null;
  error: string | null;
}>;

export type DealListAction =
  | { type: "reset" }
  | {
      type: "load-start";
      workspaceId: string;
      requestId: number;
    }
  | {
      type: "load-success";
      workspaceId: string;
      requestId: number;
      result: DealListResult;
    }
  | {
      type: "load-error";
      workspaceId: string;
      requestId: number;
      message: string;
    };

export const initialDealListState: DealListState;

export function dealListReducer(
  state: DealListState,
  action: DealListAction,
): DealListState;
