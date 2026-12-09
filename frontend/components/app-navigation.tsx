"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { useWorkspace } from "@/components/workspace-provider";

export function AppNavigation() {
  const { status } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();

  if (status !== "authenticated" || !selectedWorkspaceId) {
    return null;
  }

  return (
    <nav className="app-navigation" aria-label="Workspace navigation">
      <Link href="/">Workspace</Link>
      <Link href="/deals">Deals</Link>
    </nav>
  );
}
