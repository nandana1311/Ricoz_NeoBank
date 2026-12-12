import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  ONBOARDING_FEATURES,
  ONBOARDING_ROUTES,
  ONBOARDING_STEPS,
  WORKSPACE_PILLARS,
} from "../lib/onboarding-content.mjs";

test("onboarding landing routes point to existing registration, verification, and sign-in pages", () => {
  assert.equal(ONBOARDING_ROUTES.getStarted, "/register");
  assert.equal(ONBOARDING_ROUTES.signIn, "/login");
  assert.equal(ONBOARDING_ROUTES.verifyEmail, "/verify-email");

  for (const route of Object.values(ONBOARDING_ROUTES)) {
    const pagePath = path.resolve(
      import.meta.dirname,
      "../app",
      route.replace(/^\//, ""),
      "page.tsx",
    );
    assert.equal(
      fs.existsSync(pagePath),
      true,
      `Expected route page to exist for ${route}`,
    );
  }
});

test("onboarding landing content covers features, 3-step journey, and honest capability status", () => {
  assert.equal(ONBOARDING_FEATURES.length, 4);
  assert.equal(ONBOARDING_STEPS.length, 3);
  assert.deepEqual(
    ONBOARDING_STEPS.map((item) => item.step),
    ["01", "02", "03"],
  );

  const payoutsPillar = WORKSPACE_PILLARS.find((p) =>
    p.label.toLowerCase().includes("commissions"),
  );
  assert.ok(payoutsPillar);
  assert.equal(payoutsPillar.status, "Next release");
});


test("root route is always public and the existing workspace home remains available separately", () => {
  const rootPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../app/page.tsx"),
    "utf8",
  );
  const workspacePage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../app/workspace/page.tsx"),
    "utf8",
  );

  assert.match(rootPage, /OnboardingLanding/);
  assert.doesNotMatch(rootPage, /WorkspaceHome/);
  assert.match(workspacePage, /WorkspaceHome/);
});
