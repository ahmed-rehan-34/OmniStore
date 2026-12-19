import assert from "node:assert/strict";
import { test } from "node:test";
import { createVaultApi } from "./api";

const file = {
  id: "f1", encryptedName: "n", sizeBytes: 10, provider: "b2", status: "available",
  expiresAt: "2027-01-01T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z",
};
const summary = {
  fileCount: 1, omnistoreUsd: 0.01, allB2Usd: 0.01, allR2Usd: 0.02, allS3Usd: 0.5,
  pricesDated: "2026-12-13",
};

function api(t: import("node:test").TestContext, body: unknown) {
  t.mock.method(globalThis, "fetch", async () => Response.json(body));
  return createVaultApi(async () => "token", () => {});
}

test("listFiles keeps a valid cost summary", async (t) => {
  const result = await api(t, { files: [file], costSummary: summary }).listFiles();
  assert.deepEqual(result.costSummary, summary);
});

test("listFiles still works when the server sends no cost summary", async (t) => {
  const result = await api(t, { files: [file] }).listFiles();
  assert.equal(result.costSummary, undefined);
  assert.equal(result.files.length, 1);
});

test("listFiles rejects a malformed cost summary", async (t) => {
  await assert.rejects(api(t, { files: [file], costSummary: { ...summary, allS3Usd: "free" } }).listFiles());
  await assert.rejects(api(t, { files: [file], costSummary: { ...summary, pricesDated: "" } }).listFiles());
});
