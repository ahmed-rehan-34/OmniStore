import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, createVaultApi } from "./api";

test("protected requests use a fresh bearer token and avoid cookies/caching", async (t) => {
  let token = "first-token";
  const calls: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/vault/vault");
    calls.push(init);
    return Response.json({ kdfSalt: "salt", wrappedVaultKey: "wrapped" });
  });
  const api = createVaultApi(
    async () => token,
    () => assert.fail("unexpected expiry"),
  );
  await api.getVault();
  token = "refreshed-token";
  await api.getVault();
  assert.equal(
    new Headers(calls[0].headers).get("authorization"),
    "Bearer first-token",
  );
  assert.equal(
    new Headers(calls[1].headers).get("authorization"),
    "Bearer refreshed-token",
  );
  assert.equal(calls[0].credentials, "omit");
  assert.equal(calls[0].cache, "no-store");
  assert.equal(calls[0].redirect, "error");
});

test("missing tokens and 401 responses end the session", async (t) => {
  let expired = 0;
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 401 }),
  );
  await assert.rejects(
    createVaultApi(
      async () => undefined,
      () => expired++,
    ).getVault(),
    (e: unknown) => e instanceof ApiError && e.status === 401,
  );
  assert.equal(fetchMock.mock.callCount(), 0);
  await assert.rejects(
    createVaultApi(
      async () => "token",
      () => expired++,
    ).getVault(),
  );
  assert.equal(expired, 2);
});

test("HTML fallbacks, malformed data and private server errors are not treated as success", async (t) => {
  const responses = [
    new Response("<html>app shell</html>"),
    Response.json({ files: [{}] }),
    Response.json({ message: "PRIVATE database row" }, { status: 500 }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift()!);
  const api = createVaultApi(
    async () => "token",
    () => undefined,
  );
  await assert.rejects(api.listFiles(), /unexpected response/);
  await assert.rejects(api.listFiles(), /unexpected response/);
  await assert.rejects(
    api.listFiles(),
    (e: unknown) => e instanceof Error && !e.message.includes("PRIVATE"),
  );
});

test("confirmation must identify the same file and a real available status", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ fileId: "different", status: "available" }),
  );
  const api = createVaultApi(
    async () => "token",
    () => undefined,
  );
  await assert.rejects(api.confirm("original"), /Nothing was confirmed/);
});

test("delete accepts a completed deletion for this file, never a different file or queued response", async (t) => {
  const responses = [
    { fileId: "original", status: "deleted" },
    { fileId: "different", status: "deleted" },
    { fileId: "original", status: "deleting" },
  ];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/vault/files?id=original");
    assert.equal(init.method, "DELETE");
    return Response.json(responses.shift());
  });
  const api = createVaultApi(
    async () => "token",
    () => undefined,
  );
  assert.equal((await api.deleteFile("original")).status, "deleted");
  await assert.rejects(api.deleteFile("original"), /unexpected response/);
  await assert.rejects(api.deleteFile("original"), /unexpected response/);
});
