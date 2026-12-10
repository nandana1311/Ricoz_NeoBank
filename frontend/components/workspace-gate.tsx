"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/components/auth-provider";
import { useWorkspace } from "@/components/workspace-provider";
import { useWorkspaceAccess } from "@/components/use-workspace-access";
import type { Workspace } from "@/lib/workspace-api.mjs";
import type { Permission } from "@/lib/permissions.mjs";

type WorkspaceGateProps = Readonly<{
  area: string;
  permission?: Permission;
  children: (context: Readonly<{ workspace: Workspace; role: string | null }>) => ReactNode;
}>;

export function WorkspaceGate({ area, permission, children }: WorkspaceGateProps) {
  const { status: authStatus, sessionError, restoreSession } = useAuth();
  const { status, selectedWorkspace, error, refreshWorkspaces } = useWorkspace();
  const { role, can } = useWorkspaceAccess();

  if (authStatus === "checking") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">{area}</p>
        <h1>Checking your session</h1>
        <p>One moment while we securely confirm your sign-in.</p>
      </section>
    );
  }

  if (authStatus === "unavailable") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">{area}</p>
        <h1>We couldn&apos;t confirm your session.</h1>
        <p role="alert">{sessionError}</p>
        <button className="button button-primary" type="button" onClick={() => void restoreSession()}>
          Retry session check
        </button>
      </section>
    );
  }

  if (authStatus !== "authenticated") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">{area}</p>
        <h1>Sign in to continue.</h1>
        <p>This area is available only to authenticated workspace members.</p>
        <Link className="button button-primary" href="/login">
          Sign in
        </Link>
      </section>
    );
  }

  if (status === "idle" || status === "loading") {
    return (
      <section className="workspace-state-card" role="status">
        <p className="eyebrow">{area}</p>
        <h1>Loading workspace</h1>
        <p>Checking your active workspace membership.</p>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">{area}</p>
        <h1>We couldn&apos;t load your workspace.</h1>
        <p role="alert">{error}</p>
        <button className="button button-primary" type="button" onClick={() => void refreshWorkspaces()}>
          Try again
        </button>
      </section>
    );
  }

  if (!selectedWorkspace) {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">{area}</p>
        <h1>Choose a workspace first.</h1>
        <p>Create or select a workspace to continue.</p>
        <Link className="button button-primary" href="/">
          Go to workspace
        </Link>
      </section>
    );
  }

  if (permission && !can(permission)) {
    return (
      <section className="workspace-state-card">
        <p className="eyebrow">{area}</p>
        <h1>Not available for your role.</h1>
        <p>Ask a brokerage owner or admin if you need access to {area.toLowerCase()}.</p>
      </section>
    );
  }

  return <>{children({ workspace: selectedWorkspace, role })}</>;
}
