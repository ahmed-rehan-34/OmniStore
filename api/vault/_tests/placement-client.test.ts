import { test } from "node:test";
import assert from "node:assert/strict";
import placementHandler from "../../placement/recommend";
import { recommendPlacement, storageTarget } from "../_lib/placement";

const file = { sizeBytes: 5_000_000, retentionDays: 30, expectedReads: 2 };

// Sends the client's request straight to the real Placement handler
globalThis.fetch = (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
  let status = 0;
  let body: unknown;
  const res = {
    setHeader() {},
    status(code: number) { status = code; return this; },
    json(value: unknown) { body = value; return this; },
  };
  placementHandler({ method: "POST", headers: init.headers, body: JSON.parse(init.body) } as never, res as never);
  return new Response(JSON.stringify(body), { status });
}) as never;

test("client and Placement agree", async () => {
  process.env.PLACEMENT_SERVICE_URL = "http://placement.test";
  process.env.PLACEMENT_SERVICE_KEY = "secret";
  const result = await recommendPlacement(file);
  assert.equal(result.provider, "b2");
  assert.ok(result.estimatedCostUsd > 0);
});

test("missing settings and rejected requests throw", async () => {
  await assert.rejects(recommendPlacement({ ...file, sizeBytes: 0 }), /400/);
  delete process.env.PLACEMENT_SERVICE_KEY;
  await assert.rejects(recommendPlacement(file), /not set/);
});

test("local mode stores in MinIO", () => {
  delete process.env.STORAGE_MODE;
  assert.equal(storageTarget("r2"), "r2");
  process.env.STORAGE_MODE = "local";
  assert.equal(storageTarget("r2"), "minio");
});
