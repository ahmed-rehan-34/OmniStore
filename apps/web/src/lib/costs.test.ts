import assert from "node:assert/strict";
import { test } from "node:test";
import { costRows, formatUsd, savingPercent } from "./costs";

test("small amounts keep their precision", () => {
  assert.equal(formatUsd(0), "$0.00");
  assert.equal(formatUsd(0.00003475), "$0.000035");
  assert.equal(formatUsd(12.3456), "$12.35");
});

test("savings are relative to the baseline and absent without one", () => {
  assert.equal(savingPercent(10, 6), 40);
  assert.equal(savingPercent(0, 0), null);
  assert.ok((savingPercent(1, 1.5) ?? 0) < 0);
});

test("rows keep the agreed order", () => {
  const rows = costRows({ fileCount: 1, omnistoreUsd: 1, allB2Usd: 2, allR2Usd: 3, allS3Usd: 4, pricesDated: "x" });
  assert.deepEqual(rows.map((row) => row.key), ["omnistore", "b2", "r2", "s3"]);
});
