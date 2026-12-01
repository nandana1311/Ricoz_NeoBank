"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ApiClientError } from "@/lib/api-client.mjs";
import { useAuth } from "@/components/auth-provider";
import { SessionConfirmationError } from "@/lib/auth-api.mjs";

type Feedback =
  | { kind: "error"; message: string }
  | null;

function getLoginErrorMessage(error: unknown): string {
  if (error instanceof SessionConfirmationError) {
    return "We could not confirm your session after sign-in. Please check your connection and try again.";
  }

  if (error instanceof ApiClientError) {
    if (error.status === 401 || error.code === "AUTHENTICATION_FAILED") {
      return "We could not sign you in with those details. Check your email and password and try again.";
    }

    if (error.status === 429 || error.code === "AUTH_RATE_LIMITED") {
      return "There have been too many sign-in attempts. Please wait a little and try again.";
    }

    if (error.status === 503) {
      return "Sign-in is temporarily unavailable. Please try again later.";
    }

    if (error.status === 400) {
      return "Enter a valid email address and password, then try again.";
    }
  }

  return "We could not reach the sign-in service. Please try again.";
}

export default function LoginPage() {
  const { status, user, isSigningIn, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    try {
      await signIn({ email, password });
      setPassword("");
    } catch (error) {
      setFeedback({
        kind: "error",
        message: getLoginErrorMessage(error),
      });
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-intro" aria-labelledby="login-title">
        <p className="eyebrow">Welcome back</p>
        <h1 id="login-title">Good work starts with a clear view.</h1>
        <p>
          Sign in to your Ricoz account. Your workspace and deal tools are
          being built as part of the MVP foundation.
        </p>
      </section>

      <section className="auth-card" aria-labelledby="sign-in-heading">
        <h2 id="sign-in-heading">Sign in</h2>
        <p className="auth-card-intro">
          Use the email address and password linked to your verified account.
        </p>

        {status === "authenticated" && user ? (
          <div className="signed-in-panel" role="status">
            <p>You are signed in as</p>
            <strong>{user.email}</strong>
            <p>
              Your session is managed securely by Ricoz. Continue to your
              workspace setup and selection.
            </p>
            <Link className="button button-primary" href="/">
              Go to workspace
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        ) : (
          <>
            <form
              className="login-form"
              onSubmit={handleSubmit}
              aria-busy={isSigningIn}
            >
              <div className="form-field">
                <label htmlFor="email">Email address</label>
                <input
                  autoComplete="username"
                  autoCapitalize="none"
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@company.com"
                  required
                  disabled={isSigningIn || status === "checking"}
                />
              </div>
              <div className="form-field">
                <label htmlFor="password">Password</label>
                <input
                  autoComplete="current-password"
                  id="password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  required
                  disabled={isSigningIn || status === "checking"}
                />
              </div>

              {feedback && (
                <p
                  className="form-feedback form-feedback-error"
                  role="alert"
                  aria-live="polite"
                >
                  {feedback.message}
                </p>
              )}

              <button
                className="button button-primary"
                type="submit"
                disabled={isSigningIn || status === "checking"}
              >
                {isSigningIn
                  ? "Signing in..."
                  : status === "checking"
                    ? "Checking session..."
                    : "Sign in"}
                {!isSigningIn && status !== "checking" && (
                  <span aria-hidden="true">&rarr;</span>
                )}
              </button>
            </form>

            <p className="auth-card-footnote">
              Registration and password recovery are not available in this
              foundation yet. Contact your workspace administrator if you need
              account access.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
