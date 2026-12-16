import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { FileSummary, InitUploadRequest } from "shared";
import { createVaultApi } from "./api";
import { createVault } from "./crypto";
import { downloadFile, storageUrl, uploadFile } from "./transfers";

let key: CryptoKey;
before(async () => {
  key = (await createVault("disposable test passphrase")).key;
});

test("the full transfer sends ciphertext only, confirms after PUT, and decrypts the original bytes", async (t) => {
  const original = new File(
    ["\u0000Private project contents\n"],
    "private proposal.txt",
  );
  let init: InitUploadRequest;
  let stored: ArrayBuffer;
  let confirmed = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "/api/vault/files/init") {
        init = JSON.parse(String(options.body));
        assert.ok(!String(options.body).includes(original.name));
        assert.ok(!String(options.body).includes("Private project"));
        return Response.json({
          fileId: "file-1",
          provider: "minio",
          estimatedCostUsd: 0,
          uploadUrl: "http://localhost:9000/files/file-1",
          expiresAt: "2030-01-01T00:00:00Z",
        });
      }
      if (url === "http://localhost:9000/files/file-1") {
        assert.equal(new Headers(options.headers).get("authorization"), null);
        assert.equal(options.credentials, "omit");
        if (options.method === "PUT") {
          stored = options.body as ArrayBuffer;
          return new Response(null);
        }
        return new Response(stored);
      }
      if (url === "/api/vault/files/confirm") {
        assert.ok(stored!);
        confirmed = true;
        return Response.json({ fileId: "file-1", status: "available" });
      }
      if (url === "/api/vault/files/download?id=file-1") {
        return Response.json({
          downloadUrl: "http://localhost:9000/files/file-1",
          encryptedName: init.encryptedName,
          wrappedKey: init.wrappedKey,
          iv: init.iv,
        });
      }
      throw new Error("unexpected route");
    },
  );
  const api = createVaultApi(
    async () => "test-access-token",
    () => assert.fail("unexpected expiry"),
  );
  const phases: string[] = [];
  const response = await uploadFile(
    api,
    key,
    original,
    30,
    8,
    new AbortController().signal,
    (phase) => phases.push(phase),
  );
  assert.ok(confirmed);
  assert.equal(response.provider, "minio");
  assert.equal(init!.expectedReads, 8);
  assert.equal(init!.sizeBytes, original.size + 16);
  assert.equal(phases.length, 4);
  const file: FileSummary = {
    id: "file-1",
    encryptedName: init!.encryptedName,
    sizeBytes: stored!.byteLength,
    status: "available",
    provider: "minio",
    expiresAt: "2030-01-01T00:00:00Z",
    createdAt: new Date().toISOString(),
  };
  const downloaded = await downloadFile(
    api,
    key,
    file,
    new AbortController().signal,
  );
  assert.equal(downloaded.name, original.name);
  assert.deepEqual(downloaded.bytes, await original.arrayBuffer());
  new Uint8Array(stored!)[0] ^= 1;
  await assert.rejects(
    downloadFile(api, key, file, new AbortController().signal),
    /authenticated or decrypted/,
  );
});

for (const failure of ["stub", "put", "confirm", "cancel"]) {
  test(`${failure} failures never report a successful upload`, async (t) => {
    const calls: string[] = [];
    const controller = new AbortController();
    t.mock.method(globalThis, "fetch", async (url: string) => {
      calls.push(url);
      if (url === "/api/vault/files/init") {
        if (failure === "cancel") controller.abort();
        return Response.json({
          fileId: "id",
          provider: "b2",
          estimatedCostUsd: 0.1,
          uploadUrl:
            failure === "stub"
              ? "http://localhost:9000/stub/file"
              : "https://storage.test/file",
          expiresAt: "2030-01-01T00:00:00Z",
        });
      }
      return new Response(null, {
        status:
          failure === "put" ||
          (failure === "confirm" && url.includes("confirm"))
            ? 503
            : 200,
      });
    });
    const api = createVaultApi(
      async () => "token",
      () => undefined,
    );
    await assert.rejects(
      uploadFile(
        api,
        key,
        new File(["test"], "test.txt"),
        30,
        1,
        controller.signal,
        () => undefined,
      ),
    );
    if (failure !== "confirm")
      assert.ok(!calls.includes("/api/vault/files/confirm"));
  });
}

test("unsafe storage links and invalid settings are rejected before requests", async (t) => {
  for (const url of [
    "javascript:alert(1)",
    "http://remote.test/file",
    "https://user:password@remote.test/file",
  ]) {
    assert.throws(() => storageUrl(url), /unsafe/);
  }
  const fetchMock = t.mock.method(globalThis, "fetch", () => {
    throw new Error("should not request");
  });
  const api = createVaultApi(
    async () => "token",
    () => undefined,
  );
  await assert.rejects(
    uploadFile(
      api,
      key,
      new File(["test"], "test.txt"),
      0,
      1,
      new AbortController().signal,
      () => undefined,
    ),
  );
  assert.equal(fetchMock.mock.callCount(), 0);
});
