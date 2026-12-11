"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { authApi } from "@/lib/auth-api.mjs";

export default function VerifyEmailPage() {
  const [state, setState] = useState("checking");

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");

    if (!token) {
      setState("invalid");
      return;
    }

    let active = true;

    authApi
      .verifyEmail(token)
      .then(() => {
        if (active) setState("verified");
      })
      .catch(() => {
        if (active) setState("invalid");
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="workspace-state-card">
      <p className="eyebrow">Email verification</p>
      <h1>
        {state === "checking"
          ? "Verifying your email"
          : state === "verified"
            ? "Your email is verified"
            : "This verification link is invalid or expired"}
      </h1>
      <p>
        {state === "checking"
          ? "Please wait while we confirm your email address."
          : state === "verified"
            ? "Your account is ready. Sign in to create your workspace or accept a brokerage invitation."
            : "Request a new registration link or contact support if you need help."}
      </p>
      {state === "verified" && (
        <Link className="button button-primary" href="/login">
          Continue to sign in
        </Link>
      )}
      {state === "invalid" && (
        <Link className="button button-primary" href="/register">
          Try registering again
        </Link>
      )}
    </section>
  );
}
