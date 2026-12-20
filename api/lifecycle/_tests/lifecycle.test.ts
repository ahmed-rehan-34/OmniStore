import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { FileStatus, Provider } from "../../../shared/src/index";
import { deleteObject, type S3SendClient } from "../_lib/storage";
import {
  createRunHandler,
  createSupabaseStore,
  type RunHandlerDeps,
} from "../run";

const envNames = [
  "LIFECYCLE_SERVICE_KEY",
  "LIFECYCLE_TIME_BUDGET_MS",
  "LIFECYCLE_PROVIDERS",
  "CRON_SECRET",
  "MINIO_ENDPOINT",
  "MINIO_BUCKET",
  "MINIO_ACCESS_KEY",
  "MINIO_SECRET_KEY",
] as const;
const originalEnv = Object.fromEntries(
  envNames.map((name) => [name, process.env[name]])
);

after(() => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

interface FakeFileRow {
  id: string;
  provider: Provider;
  object_key: string;
  wrapped_key: string;
  status: FileStatus;
  expires_at: string;
  created_at?: string;
  updated_at?: string;
}

interface FakeSupabaseOptions {
  failDeleteIds?: Set<string>;
  skipClaimIds?: Set<string>;
  operations?: string[];
}

function createFakeSupabase(
  initialRows: FakeFileRow[],
  options: FakeSupabaseOptions = {}
): {
  client: SupabaseClient;
  rows: FakeFileRow[];
} {
  const rows = initialRows.map((row) => ({ ...row }));
  const operations = options.operations ?? [];

  const client = {
    from(table: string) {
      assert.equal(table, "files");
      let op: "select" | "update" | "delete" = "select";
      let patch: Partial<FakeFileRow> | null = null;
      let returnRows = false;
      let limitCount: number | null = null;
      let sortAsc = true;
      const filters: Array<(row: FakeFileRow) => boolean> = [];

      const execute = (): {
        data: unknown[] | null;
        error: { code: string; message: string } | null;
      } => {
        const matched = rows.filter((row) => filters.every((fn) => fn(row)));

        if (op === "select") {
          const ordered = [...matched].sort((a, b) =>
            sortAsc
              ? a.expires_at.localeCompare(b.expires_at)
              : b.expires_at.localeCompare(a.expires_at)
          );
          const sliced =
            limitCount === null ? ordered : ordered.slice(0, limitCount);
          return {
            data: sliced.map((r) => ({
              id: r.id,
              provider: r.provider,
              object_key: r.object_key,
              status: r.status,
            })),
            error: null,
          };
        }

        if (op === "update" && patch) {
          const updated: Array<{ id: string }> = [];
          for (const row of matched) {
            if (
              patch.status === "deleting" &&
              options.skipClaimIds?.has(row.id)
            ) {
              continue;
            }
            Object.assign(row, patch);
            operations.push(`db:update:${row.id}:${row.status}`);
            updated.push({ id: row.id });
          }
          return { data: returnRows ? updated : null, error: null };
        }

        if (op === "delete") {
          for (const row of matched) {
            if (options.failDeleteIds?.has(row.id)) {
              operations.push(`db:delete_fail:${row.id}`);
              return {
                data: null,
                error: {
                  code: "23503",
                  message: `secret db error for ${row.object_key}`,
                },
              };
            }
          }
          for (const row of matched) {
            const idx = rows.indexOf(row);
            if (idx >= 0) {
              rows.splice(idx, 1);
              operations.push(`db:delete:${row.id}`);
            }
          }
          return { data: null, error: null };
        }

        return { data: null, error: null };
      };

      const builder = {
        select() {
          if (op === "update") {
            returnRows = true;
          }
          return builder;
        },
        update(values: Partial<FakeFileRow>) {
          op = "update";
          patch = values;
          return builder;
        },
        delete() {
          op = "delete";
          return builder;
        },
        eq(col: keyof FakeFileRow, value: unknown) {
          filters.push((row) => row[col] === value);
          return builder;
        },
        in(col: keyof FakeFileRow, values: unknown[]) {
          filters.push((row) => values.includes(row[col]));
          return builder;
        },
        lte(col: keyof FakeFileRow, value: string) {
          filters.push((row) => String(row[col]) <= value);
          return builder;
        },
        order(_col: keyof FakeFileRow, opts?: { ascending?: boolean }) {
          sortAsc = opts?.ascending ?? true;
          return builder;
        },
        limit(n: number) {
          limitCount = n;
          return builder;
        },
        then<TResult1 = ReturnType<typeof execute>, TResult2 = never>(
          onfulfilled?:
            | ((value: ReturnType<typeof execute>) => TResult1 | PromiseLike<TResult1>)
            | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
        ) {
          return Promise.resolve(execute()).then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, rows };
}

async function callHandler(
  deps: RunHandlerDeps,
  options: {
    method?: string;
    serviceKey?: string | null;
    authorization?: string | null;
  } = {}
) {
  let statusCode = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
  };

  const headers: Record<string, string> = {};
  if (options.serviceKey !== null) {
    headers["x-service-key"] = options.serviceKey ?? "test-lifecycle-key";
  }
  if (options.authorization !== null && options.authorization !== undefined) {
    headers.authorization = options.authorization;
  }

  const handler = createRunHandler(deps);
  await handler(
    { method: options.method ?? "POST", headers } as VercelRequest,
    res as unknown as VercelResponse
  );

  return { status: statusCode, body };
}

test("1. POST service auth and method guards remain unchanged", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  delete process.env.CRON_SECRET;
  const { client } = createFakeSupabase([]);
  const deps: RunHandlerDeps = {
    store: createSupabaseStore(client),
    deleteObject: async () => {},
    log: () => {},
  };

  assert.equal(
    (await callHandler(deps, { serviceKey: null })).status,
    401
  );
  assert.equal(
    (await callHandler(deps, { serviceKey: "wrong-key" })).status,
    401
  );

  delete process.env.LIFECYCLE_SERVICE_KEY;
  assert.equal((await callHandler(deps)).status, 500);
});

test("1b. GET Cron auth requires the configured bearer secret", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  process.env.CRON_SECRET = "test-cron-secret";
  const { client } = createFakeSupabase([]);
  const deps: RunHandlerDeps = {
    store: createSupabaseStore(client),
    deleteObject: async () => {},
    log: () => {},
  };

  assert.equal(
    (
      await callHandler(deps, {
        method: "GET",
        serviceKey: null,
        authorization: "Bearer test-cron-secret",
      })
    ).status,
    200
  );
  assert.equal(
    (
      await callHandler(deps, {
        method: "GET",
        serviceKey: null,
        authorization: "Bearer wrong-secret",
      })
    ).status,
    401
  );
  assert.equal(
    (await callHandler(deps, { method: "GET", serviceKey: null })).status,
    401
  );

  delete process.env.CRON_SECRET;
  assert.equal(
    (
      await callHandler(deps, {
        method: "GET",
        serviceKey: null,
        authorization: "Bearer test-cron-secret",
      })
    ).status,
    401
  );
});

test("2. expired file deletes object before DB row and reports accurate counts", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const operations: string[] = [];
  const { client, rows } = createFakeSupabase(
    [
      {
        id: "file-expired-1",
        provider: "r2",
        object_key: "user-1/secret-object-key-1",
        wrapped_key: "wrapped-key-1",
        status: "available",
        expires_at: "2026-12-15T00:00:00.000Z",
      },
    ],
    { operations }
  );

  const logs: string[] = [];
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async (provider, key) => {
      operations.push(`storage:delete:${provider}:${key}`);
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: (line) => logs.push(line),
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 1, deleted: 1, failed: 0 });
  assert.equal(rows.length, 0);
  assert.deepEqual(operations, [
    "db:update:file-expired-1:expired",
    "db:update:file-expired-1:deleting",
    "storage:delete:r2:user-1/secret-object-key-1",
    "db:delete:file-expired-1",
  ]);
  assert.equal(logs.length, 2);
  const parsedLogs = logs.map((line) => JSON.parse(line));
  assert.equal(parsedLogs[0].event, "lifecycle_run_start");
  assert.equal(parsedLogs[0].batchLimit, 50);
  assert.equal(parsedLogs[0].timeBudgetMs, 8000);
  assert.equal(parsedLogs[1].event, "lifecycle_run_complete");
  assert.equal(parsedLogs[1].budgetStopped, false);
});

test("3. storage delete failure marks delete_failed, preserves DB row, and continues batch", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-fail",
      provider: "b2",
      object_key: "user-1/fail-key",
      wrapped_key: "wrapped-fail",
      status: "available",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
    {
      id: "file-ok",
      provider: "minio",
      object_key: "user-1/ok-key",
      wrapped_key: "wrapped-ok",
      status: "available",
      expires_at: "2026-12-15T01:00:00.000Z",
    },
  ]);

  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async (_provider, key) => {
      if (key.includes("fail-key")) {
        const err = new Error("B2 unreachable for user-1/fail-key");
        err.name = "ServiceUnavailable";
        throw err;
      }
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 2, deleted: 1, failed: 1 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "file-fail");
  assert.equal(rows[0].status, "delete_failed");
});

test("4. delete_failed file is retried on the next run and succeeds", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-retry",
      provider: "minio",
      object_key: "user-1/retry-key",
      wrapped_key: "wrapped-retry",
      status: "delete_failed",
      expires_at: "2026-12-14T00:00:00.000Z",
    },
  ]);

  let shouldFail = true;
  const deps: RunHandlerDeps = {
    store: createSupabaseStore(client),
    deleteObject: async () => {
      if (shouldFail) {
        throw new Error("TransientError");
      }
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  };

  const first = await callHandler(deps);
  assert.deepEqual(first.body, { scanned: 1, deleted: 0, failed: 1 });
  assert.equal(rows[0].status, "delete_failed");

  shouldFail = false;
  const second = await callHandler(deps);
  assert.deepEqual(second.body, { scanned: 1, deleted: 1, failed: 0 });
  assert.equal(rows.length, 0);
});

test("5. missing object in storage (NoSuchKey or NotFound) counts as success", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-nosuchkey",
      provider: "minio",
      object_key: "user-1/already-gone-1",
      wrapped_key: "wrapped-gone-1",
      status: "expired",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
    {
      id: "file-notfound-code",
      provider: "r2",
      object_key: "user-1/already-gone-2",
      wrapped_key: "wrapped-gone-2",
      status: "expired",
      expires_at: "2026-12-15T00:01:00.000Z",
    },
  ]);

  let listCalls = 0;
  const mockS3: S3SendClient = {
    async send(cmd) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCalls += 1;
        if (listCalls === 1) {
          return {
            Versions: [{ Key: "user-1/already-gone-1", VersionId: "v1" }],
          };
        }
        return { Versions: [], DeleteMarkers: [] };
      }
      if (cmd.input.Key === "user-1/already-gone-1") {
        const err = new Error("NoSuchKey") as Error & { name: string };
        err.name = "NoSuchKey";
        throw err;
      }
      const err = new Error("NotFound") as Error & { Code: string };
      err.Code = "NotFound";
      throw err;
    },
  };

  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: (provider, key) =>
      deleteObject(provider, key, { client: mockS3, bucket: "test-bucket" }),
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 2, deleted: 2, failed: 0 });
  assert.equal(rows.length, 0);
});

test("5b. NoSuchBucket (even with HTTP 404) throws and preserves DB row as delete_failed", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-no-bucket",
      provider: "b2",
      object_key: "user-1/missing-bucket-obj",
      wrapped_key: "wrapped-no-bucket",
      status: "expired",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
  ]);

  const mockS3: S3SendClient = {
    async send() {
      const err = new Error("The specified bucket does not exist") as Error & {
        name: string;
        $metadata: { httpStatusCode: number };
      };
      err.name = "NoSuchBucket";
      err.$metadata = { httpStatusCode: 404 };
      throw err;
    },
  };

  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: (provider, key) =>
      deleteObject(provider, key, { client: mockS3, bucket: "missing-bucket" }),
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 1, deleted: 0, failed: 1 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "file-no-bucket");
  assert.equal(rows[0].status, "delete_failed");
});

test("6. non-expired available files and pending files are never touched", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-future",
      provider: "r2",
      object_key: "user-1/future",
      wrapped_key: "wrapped-future",
      status: "available",
      expires_at: "2026-12-20T00:00:00.000Z",
    },
    {
      id: "file-pending-past",
      provider: "minio",
      object_key: "user-1/pending",
      wrapped_key: "wrapped-pending",
      status: "pending",
      expires_at: "2026-12-10T00:00:00.000Z",
    },
  ]);

  const deletedKeys: string[] = [];
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async (_provider, key) => {
      deletedKeys.push(key);
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 0, deleted: 0, failed: 0 });
  assert.deepEqual(deletedKeys, []);
  assert.deepEqual(
    rows.map((r) => ({ id: r.id, status: r.status })),
    [
      { id: "file-future", status: "available" },
      { id: "file-pending-past", status: "pending" },
    ]
  );
});

test("7. DB delete failure after storage delete resets status to delete_failed and counts failed", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase(
    [
      {
        id: "file-db-fail",
        provider: "r2",
        object_key: "user-1/db-fail",
        wrapped_key: "wrapped-db-fail",
        status: "expired",
        expires_at: "2026-12-15T00:00:00.000Z",
      },
    ],
    { failDeleteIds: new Set(["file-db-fail"]) }
  );

  let storageCalls = 0;
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async () => {
      storageCalls += 1;
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.equal(storageCalls, 1);
  assert.deepEqual(res.body, { scanned: 1, deleted: 0, failed: 1 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "delete_failed");
});

test("8. file already claimed elsewhere is skipped without calling storage", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client } = createFakeSupabase(
    [
      {
        id: "file-claimed-elsewhere",
        provider: "minio",
        object_key: "user-1/claimed",
        wrapped_key: "wrapped-claimed",
        status: "expired",
        expires_at: "2026-12-15T00:00:00.000Z",
      },
    ],
    { skipClaimIds: new Set(["file-claimed-elsewhere"]) }
  );

  let storageCalls = 0;
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async () => {
      storageCalls += 1;
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.equal(storageCalls, 0);
  assert.deepEqual(res.body, { scanned: 0, deleted: 0, failed: 0 });
});

test("9. time budget stops claiming new files early and finishes normally", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const { client, rows } = createFakeSupabase([
    {
      id: "file-1",
      provider: "minio",
      object_key: "user-1/one",
      wrapped_key: "wrapped-1",
      status: "expired",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
    {
      id: "file-2",
      provider: "minio",
      object_key: "user-1/two",
      wrapped_key: "wrapped-2",
      status: "expired",
      expires_at: "2026-12-15T01:00:00.000Z",
    },
  ]);

  let currentMs = 1_000_000;
  const logs: string[] = [];
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async () => {
      // Advance clock past the 50ms budget while finishing file-1.
      currentMs += 60;
    },
    timeBudgetMs: 50,
    now: () => new Date(currentMs),
    log: (line) => logs.push(line),
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 1, deleted: 1, failed: 0 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "file-2");
  assert.equal(rows[0].status, "expired");

  const summary = logs.map((line) => JSON.parse(line)).find((e) => e.event === "lifecycle_run_complete");
  assert.ok(summary);
  assert.equal(summary.budgetStopped, true);
  assert.equal(summary.scanned, 1);
  assert.equal(summary.deleted, 1);
});

test("10. logs never contain object keys or wrapped keys even on failure", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const secretObjectKey = "user-1/sensitive-object-key-xyz";
  const secretWrappedKey = "super-secret-wrapped-key-abc";
  const { client } = createFakeSupabase(
    [
      {
        id: "file-log-storage-fail",
        provider: "b2",
        object_key: secretObjectKey,
        wrapped_key: secretWrappedKey,
        status: "expired",
        expires_at: "2026-12-15T00:00:00.000Z",
      },
      {
        id: "file-log-db-fail",
        provider: "r2",
        object_key: `${secretObjectKey}-2`,
        wrapped_key: `${secretWrappedKey}-2`,
        status: "expired",
        expires_at: "2026-12-15T01:00:00.000Z",
      },
    ],
    { failDeleteIds: new Set(["file-log-db-fail"]) }
  );

  const logs: string[] = [];
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async (_provider, key) => {
      if (key === secretObjectKey) {
        const err = new Error(`Failed for ${secretObjectKey} with ${secretWrappedKey}`);
        err.name = "StorageTimeout";
        throw err;
      }
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: (line) => logs.push(line),
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 2, deleted: 0, failed: 2 });
  const joined = logs.join("\n");
  assert.equal(joined.includes(secretObjectKey), false);
  assert.equal(joined.includes(secretWrappedKey), false);
  assert.match(joined, /file-log-storage-fail/);
  assert.match(joined, /StorageTimeout/);
});

test("11. 60 failing delete_failed files do not starve 5 newly expired files", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  const seedRows: FakeFileRow[] = [];
  for (let i = 0; i < 60; i += 1) {
    seedRows.push({
      id: `failed-${i}`,
      provider: "b2",
      object_key: `user-1/perm-fail-${i}`,
      wrapped_key: `wrapped-fail-${i}`,
      status: "delete_failed",
      expires_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    });
  }
  for (let i = 0; i < 5; i += 1) {
    seedRows.push({
      id: `new-expired-${i}`,
      provider: "minio",
      object_key: `user-1/new-expired-${i}`,
      wrapped_key: `wrapped-new-${i}`,
      status: "available",
      expires_at: new Date(Date.UTC(2026, 11, 15, 0, i)).toISOString(),
    });
  }

  const { client, rows } = createFakeSupabase(seedRows);
  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async (_provider, key) => {
      if (key.includes("perm-fail-")) {
        const err = new Error("Permanent failure");
        err.name = "PermanentStorageError";
        throw err;
      }
    },
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 50, deleted: 5, failed: 45 });
  assert.equal(rows.length, 60);
  assert.equal(
    rows.some((r) => r.id.startsWith("new-expired-")),
    false
  );
});

test("12. provider allowlist filters expiry marking and deletion candidates", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  process.env.LIFECYCLE_PROVIDERS = "minio";
  const { client, rows } = createFakeSupabase([
    {
      id: "expired-minio",
      provider: "minio",
      object_key: "test/minio",
      wrapped_key: "wrapped-minio",
      status: "available",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
    {
      id: "expired-r2-available",
      provider: "r2",
      object_key: "test/r2-available",
      wrapped_key: "wrapped-r2-available",
      status: "available",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
    {
      id: "expired-b2",
      provider: "b2",
      object_key: "test/b2",
      wrapped_key: "wrapped-b2",
      status: "expired",
      expires_at: "2026-12-14T00:00:00.000Z",
    },
  ]);
  const logs: string[] = [];

  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async () => {},
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: (line) => logs.push(line),
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 1, deleted: 1, failed: 0 });
  assert.deepEqual(
    rows.map(({ id, status }) => ({ id, status })),
    [
      { id: "expired-r2-available", status: "available" },
      { id: "expired-b2", status: "expired" },
    ]
  );
  assert.deepEqual(JSON.parse(logs[0]).activeProviders, ["minio"]);
});

test("13. unset provider allowlist processes all providers", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  delete process.env.LIFECYCLE_PROVIDERS;
  const { client, rows } = createFakeSupabase([
    {
      id: "expired-minio-unfiltered",
      provider: "minio",
      object_key: "test/minio",
      wrapped_key: "wrapped-minio",
      status: "expired",
      expires_at: "2026-12-14T00:00:00.000Z",
    },
    {
      id: "expired-r2-unfiltered",
      provider: "r2",
      object_key: "test/r2",
      wrapped_key: "wrapped-r2",
      status: "expired",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
  ]);
  const logs: string[] = [];

  const res = await callHandler({
    store: createSupabaseStore(client),
    deleteObject: async () => {},
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: (line) => logs.push(line),
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { scanned: 2, deleted: 2, failed: 0 });
  assert.equal(rows.length, 0);
  assert.deepEqual(
    JSON.parse(logs[0]).activeProviders,
    ["minio", "b2", "r2"]
  );
});

test("14. missing storage config is logged without exposing secret values", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  delete process.env.LIFECYCLE_PROVIDERS;
  process.env.MINIO_ENDPOINT = "";
  process.env.MINIO_BUCKET = "test-bucket";
  process.env.MINIO_ACCESS_KEY = "synthetic-access-secret";
  process.env.MINIO_SECRET_KEY = "synthetic-secret-value";
  const { client } = createFakeSupabase([
    {
      id: "missing-minio-config",
      provider: "minio",
      object_key: "test/object",
      wrapped_key: "synthetic-wrapped-key",
      status: "expired",
      expires_at: "2026-12-15T00:00:00.000Z",
    },
  ]);
  const logs: string[] = [];

  const res = await callHandler({
    store: createSupabaseStore(client),
    now: () => new Date("2026-12-16T00:00:00.000Z"),
    log: (line) => logs.push(line),
  });

  assert.deepEqual(res.body, { scanned: 1, deleted: 0, failed: 1 });
  const joined = logs.join("\n");
  assert.match(joined, /Missing required environment variable: MINIO_ENDPOINT/);
  assert.match(joined, /"error":"Error"/);
  assert.equal(joined.includes("synthetic-access-secret"), false);
  assert.equal(joined.includes("synthetic-secret-value"), false);
  assert.equal(joined.includes("synthetic-wrapped-key"), false);
});

test("15. recovers stale deletion and abandoned upload at their age thresholds", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  process.env.LIFECYCLE_PROVIDERS = "b2,r2";
  const row = (id: string, status: FileStatus, changes: Partial<FakeFileRow> = {}): FakeFileRow => ({
    id, status, provider: "r2", object_key: `synthetic/${id}`, wrapped_key: "keep-until-deleted",
    expires_at: "2026-12-30T12:00:00.000Z", ...changes,
  });
  const { client, rows } = createFakeSupabase([
    row("interrupted", "deleting", { updated_at: "2026-12-20T11:45:00.000Z" }),
    row("active-delete", "deleting", { updated_at: "2026-12-20T11:45:00.001Z" }),
    row("abandoned", "pending", { created_at: "2026-12-19T12:00:00.000Z" }),
    row("active-upload", "pending", { created_at: "2026-12-19T12:00:00.001Z" }),
    row("future", "available"),
    row("other-provider", "deleting", { provider: "minio", updated_at: "2026-12-01T00:00:00.000Z" }),
  ]);
  const removed: string[] = [];
  const result = await callHandler({
    store: createSupabaseStore(client), now: () => new Date("2026-12-20T12:00:00.000Z"),
    deleteObject: async (_provider, key) => { removed.push(key); }, log: () => {},
  });
  assert.deepEqual(result.body, { scanned: 2, deleted: 2, failed: 0 });
  assert.deepEqual(removed.sort(), ["synthetic/abandoned", "synthetic/interrupted"]);
  assert.deepEqual(rows.map(r => r.id).sort(), ["active-delete", "active-upload", "future", "other-provider"]);
});

test("16. failed abandoned-upload cleanup retains metadata and is retried", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-lifecycle-key";
  process.env.LIFECYCLE_PROVIDERS = "b2,r2";
  const { client, rows } = createFakeSupabase([{
    id: "abandoned-failure", provider: "b2", object_key: "synthetic/abandoned-failure",
    wrapped_key: "preserved-wrapped-key", status: "pending",
    created_at: "2026-12-18T00:00:00.000Z", expires_at: "2026-12-30T00:00:00.000Z",
  }]);
  const deps = { store: createSupabaseStore(client), now: () => new Date("2026-12-20T12:00:00.000Z"), log: () => {} };
  const failed = await callHandler({ ...deps, deleteObject: async () => { throw new Error("synthetic outage"); } });
  assert.deepEqual(failed.body, { scanned: 1, deleted: 0, failed: 1 });
  assert.equal(rows[0].status, "delete_failed");
  assert.equal(rows[0].wrapped_key, "preserved-wrapped-key");
  const recovered = await callHandler({ ...deps, deleteObject: async () => {} });
  assert.deepEqual(recovered.body, { scanned: 1, deleted: 1, failed: 0 });
  assert.deepEqual(rows, []);
});
