import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { FileStatus } from "../../../shared/src/index";
import {
  createStatusHandler,
  createSupabaseStatusStore,
  type LifecycleStatusResponse,
  type StatusHandlerDeps,
} from "../status";

const originalKey = process.env.LIFECYCLE_SERVICE_KEY;

after(() => {
  if (originalKey === undefined) delete process.env.LIFECYCLE_SERVICE_KEY;
  else process.env.LIFECYCLE_SERVICE_KEY = originalKey;
});

interface StatusRow {
  id: string;
  object_key: string;
  encrypted_name: string;
  wrapped_key: string;
  status: FileStatus;
  expires_at: string;
}

function createFakeStatusSupabase(rows: StatusRow[]): SupabaseClient {
  const client = {
    from(table: string) {
      assert.equal(table, "files");
      let headOnly = false;
      let wantCount = false;
      let selectedCols = "";
      let limitCount: number | null = null;
      let sortAsc = true;
      const filters: Array<(row: StatusRow) => boolean> = [];

      const execute = () => {
        const matched = rows.filter((row) => filters.every((fn) => fn(row)));

        if (headOnly && wantCount) {
          return { count: matched.length, data: null, error: null };
        }

        const ordered = [...matched].sort((a, b) =>
          sortAsc
            ? a.expires_at.localeCompare(b.expires_at)
            : b.expires_at.localeCompare(a.expires_at)
        );
        const sliced =
          limitCount === null ? ordered : ordered.slice(0, limitCount);
        assert.equal(selectedCols, "expires_at");
        return {
          data: sliced.map((r) => ({ expires_at: r.expires_at })),
          error: null,
        };
      };

      const builder = {
        select(cols: string, opts?: { count?: "exact"; head?: boolean }) {
          selectedCols = cols;
          wantCount = opts?.count === "exact";
          headOnly = opts?.head === true;
          return builder;
        },
        eq(col: keyof StatusRow, value: unknown) {
          filters.push((row) => row[col] === value);
          return builder;
        },
        in(col: keyof StatusRow, values: unknown[]) {
          filters.push((row) => values.includes(row[col]));
          return builder;
        },
        lte(col: keyof StatusRow, value: string) {
          filters.push((row) => row[col] <= value);
          return builder;
        },
        order(_col: keyof StatusRow, opts?: { ascending?: boolean }) {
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

  return client as unknown as SupabaseClient;
}

async function callStatus(
  deps: StatusHandlerDeps,
  options: { method?: string; serviceKey?: string | null } = {}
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
    headers["x-service-key"] = options.serviceKey ?? "test-status-key";
  }

  const handler = createStatusHandler(deps);
  await handler(
    { method: options.method ?? "GET", headers } as VercelRequest,
    res as unknown as VercelResponse
  );

  return { status: statusCode, body };
}

test("1. auth and method guards return 405, 401, and 500", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-status-key";
  const client = createFakeStatusSupabase([]);
  const deps: StatusHandlerDeps = {
    store: createSupabaseStatusStore(client),
    log: () => {},
  };

  assert.equal((await callStatus(deps, { method: "POST" })).status, 405);
  assert.equal((await callStatus(deps, { serviceKey: null })).status, 401);
  assert.equal(
    (await callStatus(deps, { serviceKey: "wrong-key" })).status,
    401
  );

  delete process.env.LIFECYCLE_SERVICE_KEY;
  assert.equal((await callStatus(deps)).status, 500);
});

test("2. computes per-status counts, overdueCount, oldestOverdueAgeSeconds, and deletingCount accurately", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-status-key";
  const fixedNow = new Date("2026-12-18T00:10:00.000Z");

  const rows: StatusRow[] = [
    {
      id: "id-pending-past",
      object_key: "user-1/secret-obj-1",
      encrypted_name: "enc-name-1",
      wrapped_key: "wrapped-secret-1",
      status: "pending",
      expires_at: "2026-12-17T00:00:00.000Z", // pending should NOT count as overdue
    },
    {
      id: "id-avail-future",
      object_key: "user-1/secret-obj-2",
      encrypted_name: "enc-name-2",
      wrapped_key: "wrapped-secret-2",
      status: "available",
      expires_at: "2026-12-19T00:00:00.000Z",
    },
    {
      id: "id-avail-overdue",
      object_key: "user-1/secret-obj-3",
      encrypted_name: "enc-name-3",
      wrapped_key: "wrapped-secret-3",
      status: "available",
      expires_at: "2026-12-18T00:05:00.000Z", // 300s overdue
    },
    {
      id: "id-expired-oldest",
      object_key: "user-1/secret-obj-4",
      encrypted_name: "enc-name-4",
      wrapped_key: "wrapped-secret-4",
      status: "expired",
      expires_at: "2026-12-18T00:00:00.000Z", // 600s overdue (oldest)
    },
    {
      id: "id-deleting",
      object_key: "user-1/secret-obj-5",
      encrypted_name: "enc-name-5",
      wrapped_key: "wrapped-secret-5",
      status: "deleting",
      expires_at: "2026-12-17T00:00:00.000Z",
    },
    {
      id: "id-delete-failed",
      object_key: "user-1/secret-obj-6",
      encrypted_name: "enc-name-6",
      wrapped_key: "wrapped-secret-6",
      status: "delete_failed",
      expires_at: "2026-12-16T00:00:00.000Z",
    },
  ];

  const client = createFakeStatusSupabase(rows);
  const res = await callStatus({
    store: createSupabaseStatusStore(client),
    now: () => fixedNow,
    log: () => {},
  });

  assert.equal(res.status, 200);
  const body = res.body as LifecycleStatusResponse;
  assert.deepEqual(body, {
    generatedAt: "2026-12-18T00:10:00.000Z",
    counts: {
      pending: 1,
      available: 2,
      expired: 1,
      deleting: 1,
      delete_failed: 1,
    },
    overdueCount: 2,
    oldestOverdueAgeSeconds: 600,
    deletingCount: 1,
  });

  const serialized = JSON.stringify(body);
  for (const row of rows) {
    assert.equal(serialized.includes(row.id), false);
    assert.equal(serialized.includes(row.object_key), false);
    assert.equal(serialized.includes(row.encrypted_name), false);
    assert.equal(serialized.includes(row.wrapped_key), false);
  }
});

test("3. oldestOverdueAgeSeconds is null and overdueCount is 0 when nothing is overdue", async () => {
  process.env.LIFECYCLE_SERVICE_KEY = "test-status-key";
  const fixedNow = new Date("2026-12-18T00:00:00.000Z");

  const client = createFakeStatusSupabase([
    {
      id: "id-future",
      object_key: "user-1/future",
      encrypted_name: "enc-future",
      wrapped_key: "wrapped-future",
      status: "available",
      expires_at: "2026-12-20T00:00:00.000Z",
    },
    {
      id: "id-failed-visible",
      object_key: "user-1/failed-only",
      encrypted_name: "enc-failed",
      wrapped_key: "wrapped-failed",
      status: "delete_failed",
      expires_at: "2026-12-10T00:00:00.000Z",
    },
  ]);

  const res = await callStatus({
    store: createSupabaseStatusStore(client),
    now: () => fixedNow,
    log: () => {},
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    generatedAt: "2026-12-18T00:00:00.000Z",
    counts: {
      pending: 0,
      available: 1,
      expired: 0,
      deleting: 0,
      delete_failed: 1,
    },
    overdueCount: 0,
    oldestOverdueAgeSeconds: null,
    deletingCount: 0,
  });
});
