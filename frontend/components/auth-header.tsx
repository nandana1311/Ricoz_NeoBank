"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

export function AuthHeader() {
  const pathname = usePathname();
  const {
    status,
    user,
    isSigningOut,
    logoutError,
    sessionError,
    restoreSession,
    signOut,
  } = useAuth();

  if (pathname === "/") {
    if (status === "authenticated") {
      return (
        <Link className="header-action" href="/workspace">
          Open workspace
        </Link>
      );
    }
    return (
      <Link className="header-action" href="/login">
        Sign in
      </Link>
    );
  }

  if (status === "checking") {
    return (
      <span className="header-auth-status" role="status">
        Checking session…
      </span>
    );
  }

  if (status === "unavailable") {
    return (
      <div className="header-auth-control">
        <span className="header-auth-error" role="alert">
          {sessionError}
        </span>
        <button
          className="header-action"
          onClick={() => void restoreSession()}
          type="button"
        >
          Retry
        </button>
      </div>
    );
  }

  if (status === "authenticated" && user) {
    return (
      <div className="header-auth-control">
        <span className="header-user-email">{user.email}</span>
        {logoutError && (
          <span className="header-auth-error" role="alert">
            {logoutError}
          </span>
        )}
        {process.env.NEXT_PUBLIC_DEMO_MODE !== "true" && (
          <button
            className="header-action"
            disabled={isSigningOut}
            onClick={() => void signOut()}
            type="button"
          >
            {isSigningOut ? "Signing out…" : "Sign out"}
          </button>
        )}
        <Link className="header-action" href="/workspace">
          Workspace
        </Link>
      </div>
    );
  }

  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") {
    return <span className="header-auth-status">Founder demo</span>;
  }

  return (
    <Link className="header-action" href="/login">
      Sign in
    </Link>
  );
}
