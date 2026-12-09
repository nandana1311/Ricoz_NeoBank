import Link from "next/link";
import type { ReactNode } from "react";
import { AuthHeader } from "@/components/auth-header";
import { AppNavigation } from "@/components/app-navigation";

type AppShellProps = Readonly<{
  children: ReactNode;
}>;

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" href="/" aria-label="Ricoz home">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>
          <span>ricoz</span>
        </Link>
        <span className="header-context">
          Real estate finance, organized.
        </span>
        <AppNavigation />
        <AuthHeader />
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">
        <p>Ricoz Idea 33</p>
        <p>India-first real estate finance workspace</p>
      </footer>
    </div>
  );
}
