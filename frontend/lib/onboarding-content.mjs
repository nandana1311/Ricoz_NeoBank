export const ONBOARDING_ROUTES = Object.freeze({
  getStarted: "/register",
  signIn: "/login",
  verifyEmail: "/verify-email",
});

export const WORKSPACE_PILLARS = Object.freeze([
  Object.freeze({
    number: "01",
    label: "Shared brokerage workspaces",
    status: "Live",
  }),
  Object.freeze({
    number: "02",
    label: "Deal pipeline & stage history",
    status: "Live",
  }),
  Object.freeze({
    number: "03",
    label: "Role-based team access",
    status: "Live",
  }),
  Object.freeze({
    number: "04",
    label: "Commissions & payouts",
    status: "Next release",
  }),
]);

export const ONBOARDING_FEATURES = Object.freeze([
  Object.freeze({
    title: "Dedicated brokerage workspaces",
    description:
      "Create isolated workspaces for your brokerage or branch, switch cleanly between active memberships, and keep every record scoped to its workspace.",
    tag: "Workspace isolation",
  }),
  Object.freeze({
    title: "Structured deal pipeline",
    description:
      "Record deals with property references, client details, and expected close dates. Search, filter, and audit every transition from Prospecting to Closed or Lost.",
    tag: "Deal operations",
  }),
  Object.freeze({
    title: "Role-based team permissions",
    description:
      "Separate responsibilities across Brokerage Owners, Admins, Team Managers, Agents, Finance Operations, and Read-Only Reviewers—verified on every server request.",
    tag: "Access control",
  }),
  Object.freeze({
    title: "Verified fintech security",
    description:
      "Email-verified onboarding, session-cookie authentication, CSRF protection on every state change, and immutable audit trails for critical workspace actions.",
    tag: "Account security",
  }),
]);

export const ONBOARDING_STEPS = Object.freeze([
  Object.freeze({
    step: "01",
    title: "Create your account",
    description:
      "Register with your work email and a strong password to start your FINBANK onboarding.",
  }),
  Object.freeze({
    step: "02",
    title: "Verify your email",
    description:
      "Confirm the verification link sent to your inbox to activate your account securely.",
  }),
  Object.freeze({
    step: "03",
    title: "Launch your workspace",
    description:
      "Sign in, create your brokerage workspace as Brokerage Owner, and start organizing deals right away.",
  }),
]);
