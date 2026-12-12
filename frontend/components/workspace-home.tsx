"use client";

import { useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth-provider";
import { OnboardingLanding } from "@/components/onboarding-landing";
import { useWorkspace } from "@/components/workspace-provider";

function WorkspaceCreationForm({
  isCreating,
  error,
  onCreate,
  onCancel,
}: Readonly<{
  isCreating: boolean;
  error: string | null;
  onCreate: (name: string) => Promise<unknown>;
  onCancel?: () => void;
}>) {
  const [name, setName] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (
      trimmedName.length === 0 ||
      trimmedName.length > 120 ||
      /[\u0000-\u001f\u007f]/.test(trimmedName)
    ) {
      setValidationError("Enter a workspace name between 1 and 120 characters.");
      return;
    }

    setValidationError(null);
    await onCreate(trimmedName);
  }

  return (
    <form
      className="workspace-form"
      onSubmit={handleSubmit}
      aria-busy={isCreating}
    >
      <div className="form-field">
        <label htmlFor="workspace-name">Workspace name</label>
        <input
          autoComplete="organization"
          id="workspace-name"
          name="name"
          type="text"
          value={name}
          maxLength={120}
          onChange={(event) => {
            setName(event.target.value);
            setValidationError(null);
          }}
          placeholder="For example, North Realty"
          required
          disabled={isCreating}
        />
      </div>
      {(validationError || error) && (
        <p className="form-feedback form-feedback-error" role="alert">
          {validationError || error}
        </p>
      )}
      <div className="workspace-form-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={isCreating}
        >
          {isCreating ? "Creating workspace…" : "Create workspace"}
          {!isCreating && <span aria-hidden="true">&rarr;</span>}
        </button>
        {onCancel && (
          <button
            className="button button-secondary"
            type="button"
            disabled={isCreating}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function WorkspaceHome() {
  const { status, sessionError, restoreSession } = useAuth();
  const {
    status: workspaceStatus,
    workspaces,
    selectedWorkspaceId,
    selectedWorkspace,
    pendingWorkspaceId,
    isCreating,
    error,
    selectionError,
    refreshWorkspaces,
    createWorkspace,
    selectWorkspace,
  } = useWorkspace();
  const [isAddingWorkspace, setIsAddingWorkspace] = useState(false);

  if (status === "checking") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">Your account</p>
        <h1>Checking your session</h1>
        <p>One moment while we securely confirm your sign-in.</p>
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className="workspace-state-card" aria-labelledby="session-error-title">
        <p className="eyebrow">Connection issue</p>
        <h1 id="session-error-title">We couldn&apos;t check your session.</h1>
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

  if (status !== "authenticated") {
    return <OnboardingLanding />;
  }

  if (workspaceStatus === "idle" || workspaceStatus === "loading") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">Workspace</p>
        <h1>Loading your workspace</h1>
        <p>Checking your active workspace memberships.</p>
      </section>
    );
  }

  if (workspaceStatus === "error") {
    return (
      <section className="workspace-state-card" aria-labelledby="workspace-error-title">
        <p className="eyebrow">Workspace unavailable</p>
        <h1 id="workspace-error-title">We couldn&apos;t load your workspaces.</h1>
        <p className="form-feedback form-feedback-error" role="alert">
          {error}
        </p>
        <button
          className="button button-primary"
          type="button"
          onClick={() => void refreshWorkspaces()}
        >
          Retry
        </button>
      </section>
    );
  }

  if (workspaces.length === 0) {
    return (
      <div className="workspace-layout">
        <section className="workspace-intro" aria-labelledby="workspace-setup-title">
          <p className="eyebrow">Get started</p>
          <h1 id="workspace-setup-title">Create your first workspace.</h1>
          <p>
            Set up a shared space for your real estate business. You&apos;ll
            become its Brokerage Owner.
          </p>
        </section>
        <section className="workspace-card" aria-labelledby="create-workspace-title">
          <div className="workspace-card-heading">
            <span className="workspace-icon" aria-hidden="true">F</span>
            <span className="card-kicker">Workspace setup</span>
          </div>
          <h2 id="create-workspace-title">Name your workspace</h2>
          <p className="workspace-card-copy">
            Choose a name your team will recognize. You can create one
            workspace now and switch between your workspaces later.
          </p>
          <WorkspaceCreationForm
            isCreating={isCreating}
            error={error}
            onCreate={createWorkspace}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="workspace-layout workspace-layout-selected">
      <section className="workspace-intro" aria-labelledby="workspace-title">
        <p className="eyebrow">Your workspace</p>
        <h1 id="workspace-title">
          {selectedWorkspace?.name || "Choose a workspace"}
        </h1>
        <p>
          Your workspace membership is checked by FINBANK whenever you open
          workspace data.
        </p>
        {selectedWorkspace && (
          <div className="workspace-summary">
            <span className="status-dot" aria-hidden="true" />
            <span>Active workspace</span>
            <span className="workspace-role">
              {workspaces.find(
                (entry) => entry.workspace.id === selectedWorkspaceId,
              )?.membership.role}
            </span>
          </div>
        )}
      </section>

      <section className="workspace-card" aria-labelledby="workspace-switch-title">
        <div className="workspace-card-heading">
          <span className="workspace-icon" aria-hidden="true">F</span>
          <span className="card-kicker">Workspace access</span>
        </div>
        <h2 id="workspace-switch-title">Select a workspace</h2>
        <p className="workspace-card-copy">
          Switching changes the active workspace in this page. Access to
          workspace data is always verified by the server.
        </p>

        <div className="form-field">
          <label htmlFor="workspace-select">Your workspaces</label>
          <select
            id="workspace-select"
            className="workspace-select"
            value={selectedWorkspaceId || ""}
            disabled={pendingWorkspaceId !== null}
            onChange={(event) => void selectWorkspace(event.target.value)}
          >
            {workspaces.map(({ workspace, membership }) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name} · {membership.role}
              </option>
            ))}
          </select>
        </div>
        {pendingWorkspaceId && (
          <p className="workspace-inline-status" role="status">
            Checking workspace access…
          </p>
        )}
        {selectionError && (
          <div className="workspace-selection-error">
            <p className="form-feedback form-feedback-error" role="alert">
              {selectionError}
            </p>
            <button
              className="header-action"
              type="button"
              onClick={() => void refreshWorkspaces()}
            >
              Refresh workspaces
            </button>
          </div>
        )}

        {selectedWorkspace && (
          <div className="workspace-ready-panel" role="status">
            <span className="status-dot" aria-hidden="true" />
            <div>
              <strong>{selectedWorkspace.name}</strong>
              <p>Workspace details confirmed by the server.</p>
            </div>
          </div>
        )}

        <button
          className="button button-secondary workspace-add-button"
          type="button"
          onClick={() => setIsAddingWorkspace((visible) => !visible)}
        >
          {isAddingWorkspace ? "Close workspace form" : "Create another workspace"}
        </button>

        {isAddingWorkspace && (
          <WorkspaceCreationForm
            isCreating={isCreating}
            error={error}
            onCreate={async (name) => {
              const created = await createWorkspace(name);
              if (created) {
                setIsAddingWorkspace(false);
              }
            }}
            onCancel={() => setIsAddingWorkspace(false)}
          />
        )}
      </section>
    </div>
  );
}
