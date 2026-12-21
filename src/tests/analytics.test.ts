import { test } from "node:test";
import assert from "node:assert/strict";
import { pct, rankRows, certState, csvCell, toCsv, weekKey } from "../lib/analytics/analytics.ts";

test("pct: no data is null, never a fake number", () => {
  assert.equal(pct(0, 0), null); assert.equal(pct(1, 3), 33.3); assert.equal(pct(3, 3), 100);
});
test("rank: ties share a rank; small samples and no-data are not ranked", () => {
  const rows = [{ v: 90, n: 10 }, { v: 80, n: 10 }, { v: 90, n: 5 }, { v: 100, n: 2 }, { v: null, n: 9 }];
  assert.deepEqual(rankRows(rows, (r) => r.v, (r) => r.n), [1, 3, 1, null, null]);
  assert.deepEqual(rankRows(rows, (r) => r.v, (r) => r.n, 3, false), [2, 1, 2, null, null]); // lower is better
});
test("certState: valid / expiring / expired / revoked", () => {
  const now = new Date("2026-06-01T00:00:00Z"); const d = (x: string) => new Date(x);
  assert.equal(certState({ expiresAt: null, revokedAt: null }, now), "VALID");
  assert.equal(certState({ expiresAt: d("2026-06-20T00:00:00Z"), revokedAt: null }, now), "EXPIRING");
  assert.equal(certState({ expiresAt: d("2026-09-01T00:00:00Z"), revokedAt: null }, now), "VALID");
  assert.equal(certState({ expiresAt: d("2026-05-31T00:00:00Z"), revokedAt: null }, now), "EXPIRED");
  assert.equal(certState({ expiresAt: d("2026-09-01T00:00:00Z"), revokedAt: d("2026-05-01T00:00:00Z") }, now), "REVOKED");
});
test("csv: formula injection neutralised, quoting correct", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+998901234567"), "'+998901234567");
  assert.equal(csvCell("-5"), "-5"); assert.equal(csvCell("a,b"), "\"a,b\""); assert.equal(csvCell(null), "");
  assert.equal(toCsv(["a", "b"], [[1, "x\ny"]]), "a,b\r\n1,\"x\ny\"\r\n");
});
test("weekKey is stable within a week", () => {
  assert.equal(weekKey(new Date("2026-12-21T10:00:00Z")), weekKey(new Date("2026-12-27T23:00:00Z")));
  assert.notEqual(weekKey(new Date("2026-12-21T10:00:00Z")), weekKey(new Date("2026-12-28T10:00:00Z")));
});
