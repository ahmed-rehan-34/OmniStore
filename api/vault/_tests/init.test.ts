import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { InitUploadResponse } from "../../../shared/src";

const envNames = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PLACEMENT_SERVICE_URL",
  "PLACEMENT_SERVICE_KEY", "STORAGE_MODE",
  "R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
  "MINIO_ENDPOINT", "MINIO_BUCKET", "MINIO_ACCESS_KEY", "MINIO_SECRET_KEY"] as const;
const originalEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
const userId = "00000000-0000-4000-8000-000000000001";
const file = { encryptedName: "encrypted-name", sizeBytes: 1024, retentionDays: 7,
  expectedReads: 2, wrappedKey: "wrapped-file-key", iv: "file-iv" };
let handler: typeof import("../files/init").default;

before(async () => {
  // Only synthetic settings: no request ever reaches a real Supabase project.
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.R2_ENDPOINT = "https://r2.test";
  process.env.R2_BUCKET = "r2-test-bucket";
  process.env.R2_ACCESS_KEY_ID = "test-r2-key";
  process.env.R2_SECRET_ACCESS_KEY = "test-r2-secret";
  process.env.MINIO_ENDPOINT = "http://127.0.0.1:9000";
  process.env.MINIO_BUCKET = "minio-test-bucket";
  process.env.MINIO_ACCESS_KEY = "test-minio-key";
  process.env.MINIO_SECRET_KEY = "test-minio-secret";
  handler = (await import("../files/init")).default;
});

after(() => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

type Scenario = {
  placementStatus?: number;
  placementBody?: string;
  fileError?: boolean;
  keyError?: boolean;
  cleanupError?: boolean;
};
type Write = { table: string; method: string; body: unknown; url: URL };

function setup(t: TestContext, scenario: Scenario = {}) {
  process.env.PLACEMENT_SERVICE_URL = "https://placement.test/recommend";
  process.env.PLACEMENT_SERVICE_KEY = "test-service-key";
  delete process.env.STORAGE_MODE;
  const writes: Write[] = [];
  const placementRequests: { body: unknown; key: string | null }[] = [];
  const logs: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { logs.push(args); });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.href === process.env.PLACEMENT_SERVICE_URL) {
      placementRequests.push({ body: await request.json(), key: request.headers.get("x-service-key") });
      request.signal.throwIfAborted();
      return new Response(scenario.placementBody ?? JSON.stringify({
        provider: "r2", estimatedCostUsd: 0.0002, allS3CostUsd: 0.001,
        pricesDated: "2026-12-15", candidates: [],
      }), { status: scenario.placementStatus ?? 200 });
    }
    assert.equal(url.origin, "https://supabase.test", "unexpected external request");
    if (url.pathname === "/auth/v1/user") {
      assert.equal(request.headers.get("Authorization"), "Bearer test-access-token");
      return Response.json({ id: userId });
    }
    assert.match(url.pathname, /^\/rest\/v1\/(files|file_keys)$/);
    const table = url.pathname.split("/").at(-1)!;
    writes.push({ table, method: request.method, url,
      body: request.body ? await request.json() : undefined });
    const failed = request.method === "DELETE" ? scenario.cleanupError
      : table === "files" ? scenario.fileError : scenario.keyError;
    if (failed) return Response.json({ code: "23514", message: "private database row detail" }, { status: 400 });
    return new Response(null, { status: request.method === "DELETE" ? 204 : 201 });
  });
  return { writes, placementRequests, logs };
}

async function call(body: unknown = file, token = "test-access-token", method = "POST") {
  let status = 0;
  let result: unknown;
  const response = {
    status(code: number) { status = code; return this; },
    json(value: unknown) { result = value; return this; },
  };
  await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as VercelRequest,
    response as unknown as VercelResponse);
  return { status, body: result };
}

test("init uses Placement's cost and provider and stores pending metadata for the authenticated owner", async t => {
  const { writes, placementRequests } = setup(t);
  const response = await call({ ...file, owner_id: "another-user", provider: "b2", estimatedCostUsd: -1 });
  assert.equal(response.status, 200);
  const result = response.body as InitUploadResponse;
  assert.equal(result.provider, "r2");
  assert.equal(result.estimatedCostUsd, 0.0002);
  assert.match(result.fileId, /^[0-9a-f-]{36}$/);
  assert.match(result.uploadUrl, /^https:\/\/.*r2-test-bucket.*X-Amz-Signature=/);
  assert.ok(result.uploadUrl.includes(`${userId}/${result.fileId}`));
  assert.ok(Math.abs(Date.parse(result.expiresAt) - Date.now() - 7 * 86_400_000) < 5000);
  assert.deepEqual(placementRequests, [{ body: { sizeBytes: 1024, retentionDays: 7, expectedReads: 2 },
    key: "test-service-key" }]);
  assert.deepEqual(writes.map(({ table, method }) => ({ table, method })), [
    { table: "files", method: "POST" }, { table: "file_keys", method: "POST" },
  ]);
  assert.deepEqual(writes[0].body, {
    id: result.fileId, owner_id: userId, encrypted_name: file.encryptedName, size_bytes: 1024,
    provider: "r2", object_key: `${userId}/${result.fileId}`, status: "pending", retention_days: 7,
    expected_reads: 2, estimated_cost: result.estimatedCostUsd, expires_at: result.expiresAt,
  });
  assert.deepEqual(writes[1].body, { file_id: result.fileId, wrapped_key: file.wrappedKey, iv: file.iv });
});

test("local storage keeps Placement's estimate but stores the file in MinIO", async t => {
  const { writes } = setup(t);
  process.env.STORAGE_MODE = "local";
  const response = await call();
  assert.equal(response.status, 200);
  assert.equal((response.body as InitUploadResponse).provider, "minio");
    assert.match((response.body as InitUploadResponse).uploadUrl, /^http:\/\/127\.0\.0\.1:9000\/minio-test-bucket\//);
  assert.equal((response.body as InitUploadResponse).estimatedCostUsd, 0.0002);
  assert.equal((writes[0].body as Record<string, unknown>).provider, "minio");
});

test("invalid requests stop before Placement or database writes", async t => {
  const { writes, placementRequests } = setup(t);
  assert.equal((await call(file, "", "GET")).status, 405);
  assert.equal((await call(file, "")).status, 401);
  for (const bad of [null, {}, { ...file, sizeBytes: 104_857_601 },
    { ...file, retentionDays: 3651 }, { ...file, expectedReads: 1_000_001 }]) {
    assert.equal((await call(bad)).status, 400);
  }
  assert.deepEqual(placementRequests, []);
  assert.deepEqual(writes, []);
});

for (const scenario of [
  { name: "unavailable service", placementStatus: 503 },
  { name: "wrong service key", placementStatus: 401 },
  { name: "invalid JSON", placementBody: "not JSON" },
  { name: "null response", placementBody: "null" },
  { name: "unsupported provider", placementBody: '{"provider":"s3","estimatedCostUsd":0.01}' },
  { name: "negative cost", placementBody: '{"provider":"b2","estimatedCostUsd":-1}' },
  { name: "string cost", placementBody: '{"provider":"b2","estimatedCostUsd":"0.01"}' },
]) {
  test(`Placement ${scenario.name} returns 502 without creating rows`, async t => {
    const { writes } = setup(t, scenario);
    assert.deepEqual(await call(), { status: 502, body: {
      error: "placement_failed", message: "Could not choose a storage provider",
    } });
    assert.deepEqual(writes, []);
  });
}

test("Placement timeout returns 502 without creating rows", async t => {
  const { writes } = setup(t);
  const timeout = t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort(new DOMException("Placement timed out", "TimeoutError")));
  assert.equal((await call()).status, 502);
  assert.deepEqual(timeout.mock.calls[0].arguments, [5000]);
  assert.deepEqual(writes, []);
});

test("a file insert failure returns a safe error without attempting to insert a key", async t => {
  const { writes, logs } = setup(t, { fileError: true });
  assert.deepEqual(await call(), { status: 500, body: {
    error: "db_error", message: "Could not create the file record",
  } });
  assert.equal(writes.length, 1);
  assert.deepEqual(logs, [["files insert failed:", "23514"]]);
});

for (const cleanupError of [false, true]) {
  test(`key insert failure attempts rollback; cleanup failure=${cleanupError}`, async t => {
    const { writes, logs } = setup(t, { keyError: true, cleanupError });
    assert.deepEqual(await call(), { status: 500, body: {
      error: "db_error", message: "Could not store the file key",
    } });
    assert.deepEqual(writes.map(({ table, method }) => ({ table, method })), [
      { table: "files", method: "POST" }, { table: "file_keys", method: "POST" },
      { table: "files", method: "DELETE" },
    ]);
    const fileId = (writes[0].body as Record<string, unknown>).id;
    assert.equal(writes[2].url.searchParams.get("id"), `eq.${fileId}`);
    assert.equal(logs.length, cleanupError ? 2 : 1);
    assert.equal(JSON.stringify(logs).includes("private database row detail"), false);
  });
}

test("presign failure returns 500 without creating rows", async t => {
  const { writes } = setup(t);
  delete process.env.R2_BUCKET;
  try {
    assert.deepEqual(await call(), { status: 500, body: {
      error: "storage_error", message: "Could not prepare the upload",
    } });
    assert.deepEqual(writes, []);
  } finally {
    process.env.R2_BUCKET = "r2-test-bucket";
  }
});
