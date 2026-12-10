"use client";

import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";
import { WorkspaceGate } from "@/components/workspace-gate";
import type { Permission } from "@/lib/permissions.mjs";

type ModuleUnavailableProps = Readonly<{
  area: string;
  permission: Permission;
  summary: string;
  reason: string;
}>;

export function ModuleUnavailable({ area, permission, summary, reason }: ModuleUnavailableProps) {
  return (
    <WorkspaceGate area={area} permission={permission}>
      {({ workspace }) => (
        <section className="module-page">
          <PageHeader eyebrow={workspace.name} title={area} description={summary} />
          <StatePanel
            variant="empty"
            title="Not available yet"
            description={reason}
            action={
              <Link className="button button-secondary" href="/deals">
                Go to deals
              </Link>
            }
          />
        </section>
      )}
    </WorkspaceGate>
  );
}
