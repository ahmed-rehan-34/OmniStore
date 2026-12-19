import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { ListFilesResponse } from "../../../shared/src";

const envNames = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
const userId = "00000000-0000-4000-8000-000000000001";
let handler: typeof import("../files/index").default;

before(async () => {
  // Only synthetic settings: no request ever reaches a real Supabase project.
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  handler = (await import("../files/index")).default;
});

after(() => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

const row = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, encrypted_name: `name-${id}`, size_bytes: 10_000_000, provider: "minio", status,
  expires_at: "2027-01-01T00:00:00.000Z", created_at: "2026-12-01T00:00:00.000Z",
  retention_days: 30, expected_reads: 1, ...extra,
});

function setup(t: TestContext, rows: unknown[], fail = false) {
  const queries: URL[] = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, "https://supabase.test", "unexpected external request");
    if (url.pathname === "/auth/v1/user") return Response.json({ id: userId });
    assert.equal(url.pathname, "/rest/v1/files");
    queries.push(url);
    if (fail) return Response.json({ code: "XX000", message: "private database detail" }, { status: 500 });
    return Response.json(rows);
  });
  return queries;
}

async function call(method = "GET", token = "test-access-token") {
  let status = 0;
  let result: unknown;
  const headers: Record<string, string> = {};
  const response = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) { status = code; return this; },
    json(value: unknown) { result = value; return this; },
  };
  await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {} } as VercelRequest,
    response as unknown as VercelResponse);
  return { status, headers, body: result };
}

test("list returns only the signed-in user's files, newest first, without database fields", async (t) => {
  const queries = setup(t, [row("a", "available"), row("b", "pending")]);
  const response = await call();
  assert.equal(response.status, 200);
  const body = response.body as ListFilesResponse;
  assert.deepEqual(body.files.map((f) => f.id), ["a", "b"]);
  assert.deepEqual(Object.keys(body.files[0]).sort(),
    ["createdAt", "encryptedName", "expiresAt", "id", "provider", "sizeBytes", "status"]);
  assert.equal(queries[0].searchParams.get("owner_id"), `eq.${userId}`);
  assert.equal(queries[0].searchParams.get("order"), "created_at.desc");
});

test("cost summary counts only pending and available files", async (t) => {
  setup(t, [row("a", "available"), row("b", "pending"), row("c", "deleting"), row("d", "expired")]);
  const body = (await call()).body as ListFilesResponse;
  assert.equal(body.files.length, 4);
  assert.equal(body.costSummary?.fileCount, 2);
  assert.ok(body.costSummary!.omnistoreUsd > 0);
  assert.ok(body.costSummary!.omnistoreUsd <= Math.min(body.costSummary!.allB2Usd, body.costSummary!.allR2Usd));
});

test("a user with no files gets an empty list and an empty summary", async (t) => {
  setup(t, []);
  const body = (await call()).body as ListFilesResponse;
  assert.deepEqual(body.files, []);
  assert.equal(body.costSummary?.fileCount, 0);
});

test("wrong method, missing token and database errors are handled without leaking details", async (t) => {
  setup(t, [], true);
  const wrongMethod = await call("POST");
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, "GET, DELETE");
  assert.equal((await call("GET", "")).status, 401);
  const failed = await call();
  assert.equal(failed.status, 500);
  assert.ok(!JSON.stringify(failed.body).includes("private database detail"));
});