import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePlacement, estimateCost } from "../_lib/cost";
import { PRICES } from "../_lib/pricing";
import { parseRequest } from "../_lib/validate";

const file = { sizeBytes: 100_000_000, retentionDays: 30, expectedDownloads: 1 };
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test("B2: 100 MB for 30 days is storage only", () => {
  close(estimateCost(file, PRICES.b2).total, 0.000695);
});

test("R2: storage plus one upload and one download", () => {
  close(estimateCost(file, PRICES.r2).total, 0.0015 + 0.0000045 + 0.00000036);
});

test("B2 charges only downloads beyond 3x", () => {
  close(estimateCost({ ...file, expectedDownloads: 5 }, PRICES.b2).egress, 0.002);
});

test("rarely read files go to B2, heavily read files to R2", () => {
  assert.equal(choosePlacement(file)?.provider, "b2");
  assert.equal(choosePlacement({ ...file, expectedDownloads: 10 })?.provider, "r2");
});

test("S3 is never chosen; unavailable providers are skipped", () => {
  assert.equal(choosePlacement(file, ["b2"])?.provider, "r2");
  assert.equal(choosePlacement(file, ["b2", "r2"]), null);
});

test("bad input is rejected", () => {
  for (const bad of [null, {}, { ...file, sizeBytes: -1 }, { ...file, retentionDays: 1.5 },
    { ...file, excludeProviders: ["toString"] }]) {
    assert.equal(parseRequest(bad).ok, false);
  }
  assert.equal(parseRequest(file).ok, true);
});
