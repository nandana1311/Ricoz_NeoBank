import Link from "next/link";
import type { ReactNode } from "react";
import { AuthHeader } from "@/components/auth-header";
import { WorkspaceFrame } from "@/components/workspace-frame";

type AppShellProps = Readonly<{
  children: ReactNode;
}>;

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" href="/" aria-label="FINBANK home">
          <span className="brand-mark" aria-hidden="true">
            F
          </span>
          <span className="brand-wordmark">FINBANK</span>
        </Link>
        <span className="header-context">
          Real estate finance, organized.
        </span>
        <AuthHeader />
      </header>
      <WorkspaceFrame>{children}</WorkspaceFrame>
      <footer className="site-footer">
        <p>FINBANK</p>
        <p>India-first real estate finance workspace</p>
      </footer>
    </div>
  );
}
