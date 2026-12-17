import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeCosts } from "../_lib/summary";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test("an empty vault costs nothing", () => {
  const summary = summarizeCosts([]);
  assert.equal(summary.fileCount, 0);
  assert.equal(summary.omnistoreUsd, 0);
});

test("each file uses its cheaper provider", () => {
  const rarelyRead = { sizeBytes: 100_000_000, retentionDays: 30, expectedReads: 1 }; // B2 cheaper
  const oftenRead = { sizeBytes: 100_000_000, retentionDays: 30, expectedReads: 10 }; // R2 cheaper
  const summary = summarizeCosts([rarelyRead, oftenRead]);
  assert.equal(summary.fileCount, 2);
  assert.ok(summary.omnistoreUsd < summary.allB2Usd);
  assert.ok(summary.omnistoreUsd < summary.allR2Usd);
  assert.ok(summary.allS3Usd > summary.allB2Usd);
  close(summary.omnistoreUsd, 0.000695 + (0.0015 + 4.5e-6 + 10 * 0.36e-6));
});

test("one file, one best provider: the totals match", () => {
  const summary = summarizeCosts([{ sizeBytes: 5_000_000, retentionDays: 30, expectedReads: 2 }]);
  close(summary.omnistoreUsd, summary.allB2Usd);
});
