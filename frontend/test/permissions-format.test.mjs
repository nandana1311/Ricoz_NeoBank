import assert from "node:assert/strict";
import test from "node:test";
import { formatDate, formatInr, toPaise } from "../lib/format.mjs";
import {
  PERMISSIONS,
  getRoleLabel,
  getRolePermissions,
  hasPermission,
} from "../lib/permissions.mjs";

test("role permissions mirror backend policy", () => {
  assert.equal(hasPermission("brokerage_owner", PERMISSIONS.REPORTS_EXPORT), true);
  assert.equal(
    hasPermission("brokerage_admin", PERMISSIONS.WORKSPACE_TRANSFER_OWNERSHIP),
    false,
  );
  assert.equal(hasPermission("agent", PERMISSIONS.DEALS_UPDATE), true);
  assert.equal(hasPermission("agent", PERMISSIONS.COMMISSIONS_MANAGE), false);
  assert.equal(hasPermission("team_manager", PERMISSIONS.DEALS_ARCHIVE), false);
  assert.equal(
    hasPermission("finance_operations", PERMISSIONS.PAYMENTS_MANAGE),
    true,
  );
  assert.equal(hasPermission("finance_operations", PERMISSIONS.DEALS_CREATE), false);
  assert.equal(
    hasPermission("read_only_reviewer", PERMISSIONS.DEALS_CREATE),
    false,
  );
  assert.equal(getRolePermissions("read_only_reviewer").length, 9);
});

test("unknown roles fail closed", () => {
  assert.equal(hasPermission(undefined, PERMISSIONS.DEALS_VIEW), false);
  assert.equal(hasPermission("toString", PERMISSIONS.DEALS_VIEW), false);
  assert.equal(hasPermission("platform_administrator", PERMISSIONS.DEALS_VIEW), false);
  assert.deepEqual(getRolePermissions("nope"), []);
  assert.equal(getRoleLabel("agent"), "Agent");
  assert.equal(getRoleLabel(""), "Unknown role");
});

test("toPaise parses decimal strings without floats", () => {
  assert.equal(toPaise("0.1"), 10n);
  assert.equal(toPaise("12.345"), 1235n);
  assert.equal(toPaise("12.344"), 1234n);
  assert.equal(toPaise("-5.50"), -550n);
  assert.equal(toPaise("-0.001"), 0n);
  assert.equal(toPaise("99999999999999999.99"), 9999999999999999999n);
  assert.equal(toPaise("1e5"), null);
  assert.equal(toPaise(""), null);
  assert.equal(toPaise(100), null);
});

test("formatInr uses Indian digit grouping", () => {
  assert.equal(formatInr("1234567.5"), "₹12,34,567.50");
  assert.equal(formatInr("0"), "₹0.00");
  assert.equal(formatInr("-1500"), "-₹1,500.00");
  assert.equal(formatInr("abc"), "—");
  assert.equal(formatInr(null, { fallback: "n/a" }), "n/a");
});

test("formatDate handles missing and invalid values", () => {
  assert.equal(formatDate(null), "Not set");
  assert.equal(formatDate("not-a-date"), "Not set");
  assert.match(formatDate("2026-03-15T00:00:00.000Z"), /2026/);
});
