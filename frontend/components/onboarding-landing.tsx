"use client";

import Link from "next/link";
import {
  ONBOARDING_FEATURES,
  ONBOARDING_ROUTES,
  ONBOARDING_STEPS,
  WORKSPACE_PILLARS,
} from "@/lib/onboarding-content.mjs";

export function OnboardingLanding() {
  return (
    <div className="onboarding-landing">
      <section className="landing-page" aria-labelledby="landing-title">
        <div className="landing-copy">
          <p className="eyebrow">Ricoz NeoBank · India-first real estate finance</p>
          <h1 id="landing-title">
            Organize every deal and brokerage workspace with clarity.
          </h1>
          <p className="landing-description">
            Built for Indian real estate agents and brokerages to structure
            workspaces, track deals from prospecting to close, and enforce
            clear team permissions in one verified platform.
          </p>
          <div className="landing-actions">
            <Link
              className="button button-primary"
              href={ONBOARDING_ROUTES.getStarted}
            >
              Get Started
              <span aria-hidden="true">&rarr;</span>
            </Link>
            <Link
              className="button button-secondary"
              href={ONBOARDING_ROUTES.signIn}
            >
              Sign In
            </Link>
          </div>
          <p className="availability-note">
            Verify your email after registration to create your brokerage
            workspace.
          </p>
        </div>

        <aside className="foundation-card" aria-label="Workspace capabilities">
          <div className="card-kicker">
            <span className="status-dot" aria-hidden="true" />
            Ricoz NeoBank Workspace
          </div>
          <h2>Built around the workflows brokerages rely on.</h2>
          <p>
            Start with tenant-isolated workspaces, structured deal pipelines,
            and role-based access control—ready as your team scales.
          </p>
          <ul className="product-area-list">
            {WORKSPACE_PILLARS.map((pillar) => (
              <li key={pillar.label}>
                <span className="area-number">{pillar.number}</span>
                <span>{pillar.label}</span>
                <span
                  className={
                    pillar.status === "Live"
                      ? "status-badge badge-positive pillar-badge"
                      : "status-badge badge-muted pillar-badge"
                  }
                >
                  {pillar.status}
                </span>
              </li>
            ))}
          </ul>
          <div className="card-footnote">
            <span aria-hidden="true">IN</span>
            <span>Designed for India&apos;s real estate market</span>
          </div>
        </aside>
      </section>

      <section
        className="landing-section"
        aria-labelledby="features-heading"
      >
        <div className="landing-section-header">
          <p className="eyebrow">Why Ricoz NeoBank</p>
          <h2 id="features-heading">
            Operational control for agents, finance teams, and brokerage owners.
          </h2>
          <p>
            Every workspace enforces strict tenant boundaries and clear roles so
            your brokerage stays audit-ready as deal volume grows.
          </p>
        </div>
        <div className="landing-feature-grid">
          {ONBOARDING_FEATURES.map((feature) => (
            <article className="surface-card landing-feature-card" key={feature.title}>
              <span className="status-badge badge-neutral landing-feature-tag">
                {feature.tag}
              </span>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        className="landing-section"
        aria-labelledby="how-it-works-heading"
      >
        <div className="landing-section-header">
          <p className="eyebrow">How it works</p>
          <h2 id="how-it-works-heading">
            From sign-up to an active workspace in three steps.
          </h2>
        </div>
        <ol className="onboarding-steps-grid">
          {ONBOARDING_STEPS.map((item) => (
            <li className="surface-card onboarding-step-card" key={item.step}>
              <span className="onboarding-step-number">{item.step}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        className="surface-card landing-cta-band"
        aria-labelledby="onboarding-cta-heading"
      >
        <div className="landing-cta-copy">
          <p className="eyebrow">Start onboarding</p>
          <h2 id="onboarding-cta-heading">
            Ready to set up your brokerage workspace?
          </h2>
          <p>
            Create a verified Ricoz NeoBank account to launch your workspace, or
            sign in if your account is already active.
          </p>
        </div>
        <div className="landing-cta-actions">
          <Link
            className="button button-primary"
            href={ONBOARDING_ROUTES.getStarted}
          >
            Create account
            <span aria-hidden="true">&rarr;</span>
          </Link>
          <Link
            className="button button-secondary"
            href={ONBOARDING_ROUTES.signIn}
          >
            Sign In
          </Link>
        </div>
      </section>
    </div>
  );
}
