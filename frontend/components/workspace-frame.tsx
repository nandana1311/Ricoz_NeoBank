"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppNavigation } from "@/components/app-navigation";
import { useAuth } from "@/components/auth-provider";
import { useWorkspace } from "@/components/workspace-provider";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";

export function WorkspaceFrame({ children }: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const { status } = useAuth();
  const { selectedWorkspace } = useWorkspace();

  if (
    pathname !== "/workspace" ||
    status !== "authenticated" ||
    !selectedWorkspace
  ) {
    return <main className="site-main">{children}</main>;
  }

  return (
    <div className="workspace-frame">
      <aside className="workspace-sidebar" aria-label="Workspace">
        <WorkspaceSwitcher />
        <AppNavigation />
      </aside>
      <main className="workspace-content">{children}</main>
    </div>
  );
}
