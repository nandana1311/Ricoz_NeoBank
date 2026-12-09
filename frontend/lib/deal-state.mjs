export const initialDealListState = Object.freeze({
  workspaceId: null,
  requestId: 0,
  status: "idle",
  deals: [],
  pagination: null,
  error: null,
});

export function dealListReducer(state, action) {
  if (action.type === "reset") {
    return initialDealListState;
  }

  if (action.type === "load-start") {
    const workspaceChanged = state.workspaceId !== action.workspaceId;
    return {
      workspaceId: action.workspaceId,
      requestId: action.requestId,
      status: "loading",
      deals: workspaceChanged ? [] : state.deals,
      pagination: workspaceChanged ? null : state.pagination,
      error: null,
    };
  }

  if (
    state.workspaceId !== action.workspaceId ||
    state.requestId !== action.requestId
  ) {
    return state;
  }

  if (action.type === "load-success") {
    return {
      ...state,
      status: "ready",
      deals: action.result.deals,
      pagination: action.result.pagination,
      error: null,
    };
  }

  if (action.type === "load-error") {
    return {
      ...state,
      status: "error",
      error: action.message,
    };
  }

  return state;
}
