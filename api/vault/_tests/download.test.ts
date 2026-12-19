import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { DownloadResponse } from "../../../shared/src/index";

const envNames = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "STORAGE_MODE",
  "MINIO_ENDPOINT",
  "MINIO_REGION",
  "MINIO_BUCKET",
  "MINIO_ACCESS_KEY",
  "MINIO_SECRET_KEY",
] as const;

const originalEnv = Object.fromEntries(
  envNames.map((name) => [name, process.env[name]]),
);

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherUserId = "00000000-0000-4000-8000-000000000002";
const fileId = "11111111-1111-4111-8111-111111111111";

let handler: typeof import("../files/download/index").default;

before(async () => {
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.STORAGE_MODE = "local";
  process.env.MINIO_ENDPOINT = "http://127.0.0.1:9000";
  process.env.MINIO_REGION = "us-east-1";
  process.env.MINIO_BUCKET = "omnistore-dev";
  process.env.MINIO_ACCESS_KEY = "minioadmin";
  process.env.MINIO_SECRET_KEY = "minioadmin";

  handler = (await import("../files/download/index")).default;
});

after(() => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

interface MockOptions {
  fileRow?: Record<string, unknown> | null;
  fileFail?: boolean;
  keyRow?: Record<string, unknown> | null;
  keyFail?: boolean;
}

function setup(t: TestContext, options: MockOptions = {}) {
  t.mock.method(console, "error", () => {});
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      assert.equal(
        url.origin,
        "https://supabase.test",
        "unexpected external request",
      );

      if (url.pathname === "/auth/v1/user") {
        return Response.json({ id: ownerId });
      }

      if (url.pathname === "/rest/v1/files") {
        if (options.fileFail) {
          return Response.json(
            { code: "XX000", message: "private database detail" },
            { status: 500 },
          );
        }
        return Response.json(
          options.fileRow
            ? { expires_at: "2030-01-01T00:00:00Z", ...options.fileRow }
            : null,
        );
      }

      if (url.pathname === "/rest/v1/file_keys") {
        if (options.keyFail) {
          return Response.json(
            { code: "XX000", message: "private key database detail" },
            { status: 500 },
          );
        }
        return Response.json(options.keyRow ?? null);
      }

      return new Response("Not Found", { status: 404 });
    },
  );
}

async function call(
  method = "GET",
  query: Record<string, unknown> = { id: fileId },
  token = "test-access-token",
) {
  let status = 0;
  let result: unknown;
  const headers: Record<string, string> = {};
  const response = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      status = code;
      return this;
    },
    json(value: unknown) {
      result = value;
      return this;
    },
  };

  await handler(
    {
      method,
      query,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    } as VercelRequest,
    response as unknown as VercelResponse,
  );

  return { status, headers, body: result };
}

test("returns 200 with presigned downloadUrl and key metadata for an available owned file", async (t) => {
  setup(t, {
    fileRow: {
      id: fileId,
      owner_id: ownerId,
      encrypted_name: "enc-name.bin",
      object_key: `${ownerId}/${fileId}`,
      provider: "minio",
      status: "available",
    },
    keyRow: {
      wrapped_key: "base64-wrapped-key",
      iv: "base64-iv",
    },
  });

  const res = await call();
  assert.equal(res.status, 200);
  const body = res.body as DownloadResponse;
  assert.equal(body.wrappedKey, "base64-wrapped-key");
  assert.equal(body.iv, "base64-iv");
  assert.equal(body.encryptedName, "enc-name.bin");
  assert.ok(body.downloadUrl.startsWith("http://127.0.0.1:9000/"));
  assert.ok(body.downloadUrl.includes("X-Amz-Signature="));
});

test("an expired owned file cannot be downloaded before lifecycle changes its status", async (t) => {
  setup(t, {
    fileRow: {
      id: fileId,
      owner_id: ownerId,
      encrypted_name: "expired",
      object_key: `${ownerId}/${fileId}`,
      provider: "minio",
      status: "available",
      expires_at: "2000-01-01T00:00:00Z",
    },
    keyRow: { wrapped_key: "wrapped", iv: "iv" },
  });
  assert.equal((await call()).status, 409);
});

test("rejects wrong method (405 + Allow), missing token (401), and invalid id (400)", async (t) => {
  setup(t);

  const wrongMethod = await call("POST");
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, "GET");

  assert.equal((await call("GET", { id: fileId }, "")).status, 401);
  assert.equal((await call("GET", {})).status, 400);
  assert.equal((await call("GET", { id: "not-a-uuid" })).status, 400);
});

test("returns 404 when file is missing or owned by another user", async (t) => {
  setup(t, { fileRow: null });
  assert.equal((await call()).status, 404);

  setup(t, {
    fileRow: {
      id: fileId,
      owner_id: otherUserId,
      encrypted_name: "enc-name.bin",
      object_key: `${otherUserId}/${fileId}`,
      provider: "minio",
      status: "available",
    },
  });
  assert.equal((await call()).status, 404);
});

test("returns 409 when file status is not available", async (t) => {
  for (const status of ["pending", "deleting", "delete_failed", "expired"]) {
    setup(t, {
      fileRow: {
        id: fileId,
        owner_id: ownerId,
        encrypted_name: "enc-name.bin",
        object_key: `${ownerId}/${fileId}`,
        provider: "minio",
        status,
      },
    });
    assert.equal(
      (await call()).status,
      409,
      `expected 409 for status ${status}`,
    );
  }
});

test("returns 404 when key metadata is missing and 500 without leaking DB details on errors", async (t) => {
  setup(t, {
    fileRow: {
      id: fileId,
      owner_id: ownerId,
      encrypted_name: "enc-name.bin",
      object_key: `${ownerId}/${fileId}`,
      provider: "minio",
      status: "available",
    },
    keyRow: null,
  });
  assert.equal((await call()).status, 404);

  setup(t, { fileFail: true });
  const fileFailed = await call();
  assert.equal(fileFailed.status, 500);
  assert.ok(
    !JSON.stringify(fileFailed.body).includes("private database detail"),
  );

  setup(t, {
    fileRow: {
      id: fileId,
      owner_id: ownerId,
      encrypted_name: "enc-name.bin",
      object_key: `${ownerId}/${fileId}`,
      provider: "minio",
      status: "available",
    },
    keyFail: true,
  });
  const keyFailed = await call();
  assert.equal(keyFailed.status, 500);
  assert.ok(
    !JSON.stringify(keyFailed.body).includes("private key database detail"),
  );
});
