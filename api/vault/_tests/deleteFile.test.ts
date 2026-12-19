import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Provider } from "../../../shared/src/index";

const envNames = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
const ownerId = "00000000-0000-4000-8000-000000000001";
const fileId = "00000000-0000-4000-8000-0000000000aa";

let deleteOwnedFile: typeof import("../_lib/deleteFile").deleteOwnedFile;

before(async () => {
  // Only synthetic settings: no request ever reaches a real Supabase project.
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  deleteOwnedFile = (await import("../_lib/deleteFile")).deleteOwnedFile;
});

after(() => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

type Query = {
  table: string;
  op: "select" | "update" | "delete";
  values?: Record<string, unknown>;
  filters: [string, string, unknown][];
  returning: boolean;
  maybeSingle: boolean;
};
type Result = { data?: unknown; error?: { code: string } | null };

/** Chainable fake that records every query and answers it via `resolve`. */
function fakeDb(resolve: (q: Query) => Result) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, op: "select", filters: [], returning: false, maybeSingle: false };
      queries.push(q);
      const finish = () => {
        const r = resolve(q);
        return { data: r.data ?? null, error: r.error ?? null };
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = {
        select() {
          if (q.op === "update") q.returning = true;
          return b;
        },
        update(values: Record<string, unknown>) {
          q.op = "update";
          q.values = values;
          return b;
        },
        delete() {
          q.op = "delete";
          return b;
        },
        eq(column: string, value: unknown) {
          q.filters.push(["eq", column, value]);
          return b;
        },
        in(column: string, value: unknown) {
          q.filters.push(["in", column, value]);
          return b;
        },
        maybeSingle() {
          q.maybeSingle = true;
          return Promise.resolve(finish());
        },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return Promise.resolve(finish()).then(onFulfilled, onRejected);
        },
      };
      return b;
    },
  };
  return { db: db as unknown as SupabaseClient, queries };
}

const hasFilter = (q: Query, column: string, value: unknown) =>
  q.filters.some(([, c, v]) => c === column && JSON.stringify(v) === JSON.stringify(value));
const isClaim = (q: Query) => q.op === "update" && q.values?.status === "deleting";
const isMarkFailed = (q: Query) => q.op === "update" && q.values?.status === "delete_failed";
const isRowDelete = (q: Query) => q.op === "delete";
const claimedRow = { id: fileId, provider: "r2", object_key: "objects/abc" };

function deps(db: SupabaseClient, removeObject?: (p: Provider, k: string) => Promise<void>) {
  const removed: [Provider, string][] = [];
  const logs: string[] = [];
  return {
    removed,
    logs,
    deps: {
      db,
      removeObject:
        removeObject ??
        (async (provider: Provider, key: string) => {
          removed.push([provider, key]);
        }),
      log: (line: string) => {
        logs.push(line);
      },
    },
  };
}

test("deletes an available file: claim, object removed, row deleted", async () => {
  const { db, queries } = fakeDb((q) => (isClaim(q) ? { data: [claimedRow] } : {}));
  const d = deps(db);

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "deleted" });
  assert.deepEqual(d.removed, [["r2", "objects/abc"]]);
  assert.equal(queries.length, 2);
  assert.ok(isClaim(queries[0]));
  assert.ok(hasFilter(queries[0], "id", fileId));
  assert.ok(hasFilter(queries[0], "owner_id", ownerId));
  assert.ok(hasFilter(queries[0], "status", ["available", "expired", "delete_failed"]));
  assert.ok(isRowDelete(queries[1]));
  assert.ok(hasFilter(queries[1], "status", "deleting"));
  assert.ok(!queries.some(isMarkFailed));
});

test("returns not_found without touching storage when no row matches the owner", async () => {
  const { db, queries } = fakeDb((q) => (isClaim(q) ? { data: [] } : { data: null }));
  const d = deps(db);

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "not_found" });
  assert.equal(d.removed.length, 0);
  assert.ok(!queries.some(isRowDelete));
  const read = queries.find((q) => q.op === "select");
  assert.ok(read && hasFilter(read, "owner_id", ownerId));
});

for (const status of ["pending", "deleting"]) {
  test(`returns conflict for a ${status} file without touching storage`, async () => {
    const { db, queries } = fakeDb((q) =>
      isClaim(q) ? { data: [] } : q.op === "select" ? { data: { status } } : {}
    );
    const d = deps(db);

    const result = await deleteOwnedFile(fileId, ownerId, d.deps);

    assert.deepEqual(result, { outcome: "conflict", status });
    assert.equal(d.removed.length, 0);
    assert.ok(!queries.some(isRowDelete));
    assert.ok(!queries.some(isMarkFailed));
  });
}

test("storage failure marks the row delete_failed and keeps the row", async () => {
  const { db, queries } = fakeDb((q) => (isClaim(q) ? { data: [claimedRow] } : {}));
  const boom = new Error("secret-provider-detail");
  boom.name = "BoomError";
  const d = deps(db, async () => {
    throw boom;
  });

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "failed", step: "storage_delete" });
  assert.ok(!queries.some(isRowDelete), "row must not be deleted when storage fails");
  const mark = queries.find(isMarkFailed);
  assert.ok(mark, "row should be marked delete_failed");
  assert.ok(hasFilter(mark, "id", fileId));
  assert.ok(hasFilter(mark, "status", "deleting"));
  const logged = d.logs.join("\n");
  assert.match(logged, /BoomError/);
  assert.doesNotMatch(logged, /secret-provider-detail/);
});

test("row delete failure marks the row delete_failed", async () => {
  const { db, queries } = fakeDb((q) => {
    if (isClaim(q)) return { data: [claimedRow] };
    if (isRowDelete(q)) return { error: { code: "XX000" } };
    return {};
  });
  const d = deps(db);

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "failed", step: "db_delete" });
  assert.deepEqual(d.removed, [["r2", "objects/abc"]]);
  assert.ok(queries.some(isMarkFailed));
});

test("claim query error returns failed at claim and never touches storage", async () => {
  const { db, queries } = fakeDb(() => ({ error: { code: "XX000" } }));
  const d = deps(db);

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "failed", step: "claim" });
  assert.equal(d.removed.length, 0);
  assert.equal(queries.length, 1);
});

test("a failing mark-as-failed update does not throw or change the outcome", async () => {
  const { db } = fakeDb((q) => {
    if (isClaim(q)) return { data: [claimedRow] };
    if (isMarkFailed(q)) return { error: { code: "XX000" } };
    return {};
  });
  const d = deps(db, async () => {
    throw new Error("storage down");
  });

  const result = await deleteOwnedFile(fileId, ownerId, d.deps);

  assert.deepEqual(result, { outcome: "failed", step: "storage_delete" });
  assert.match(d.logs.join("\n"), /vault_mark_failed_error/);
});