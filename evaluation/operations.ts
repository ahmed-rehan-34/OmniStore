// Real container outage/recovery with a disposable Supabase owner.
// Run: npx tsx evaluation/operations.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { loadEnvFile } from "node:process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { CreateBucketCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createSupabaseStore, executeLifecycleRun } from "../api/lifecycle/run";
import { createSupabaseStatusStore, getLifecycleStatus } from "../api/lifecycle/status";
import { createS3Client, deleteObject, getProviderConfig } from "../api/lifecycle/_lib/storage";

const container = "omnistore-operations-minio";
const image = "pgsty/silo:RELEASE.2026-12-07T07-00-00Z@sha256:03a0c8c46c8d171499b7a7765aaea4e868b1efa6c2706b792f863ceffcf3a293";
const endpoint = "http://127.0.0.1:19000";
const bucket = "omnistore-operations";
const events: object[] = [];
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const record = (step: string, detail: object) => {
  const event = { at: new Date().toISOString(), step, ...detail };
  events.push(event); console.log(JSON.stringify(event));
};

async function main() {
  loadEnvFile(".env");
  assert(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY, "Configure Supabase in the ignored root .env");
  Object.assign(process.env, {
    MINIO_ENDPOINT: endpoint, MINIO_BUCKET: bucket,
    MINIO_ACCESS_KEY: randomBytes(15).toString("hex"), MINIO_SECRET_KEY: randomBytes(30).toString("hex"),
    LIFECYCLE_PROVIDERS: "minio",
  });
  process.env.MINIO_ROOT_USER = process.env.MINIO_ACCESS_KEY;
  process.env.MINIO_ROOT_PASSWORD = process.env.MINIO_SECRET_KEY;
  // Refuse to stop or remove any pre-existing container, including teammates' work.
  assert(!docker("ps", "-a", "--filter", `name=^/${container}$`, "--format", "{{.Names}}"), "The operations container already exists; inspect it before rerunning");
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const storage = createS3Client(getProviderConfig("minio"), 1500);
  let owner = "";
  let createdContainer = false;
  let passed = false;
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  try {
    docker("run", "-d", "--name", container, "--label", "omnistore.evaluation=operations", "-p", "127.0.0.1:19000:9000", "--env", "MINIO_ROOT_USER", "--env", "MINIO_ROOT_PASSWORD", image, "server", "/data");
    createdContainer = true;
    let ready = false;
    for (let n = 0; n < 60; n++) {
      try { ready = (await fetch(endpoint + "/minio/health/live")).ok; } catch { /* Wait for this container only. */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert(ready, "Local object storage did not start");
    await storage.send(new CreateBucketCommand({ Bucket: bucket }));
    const user = await admin.auth.admin.createUser({ email: `omnistore-operations-${randomUUID()}@example.com`, password: randomBytes(30).toString("base64url"), email_confirm: true });
    assert(!user.error && user.data.user, "Could not create disposable owner");
    owner = user.data.user.id;
    const scoped = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (input, init) => {
        const request = new Request(input, init); const url = new URL(request.url);
        assert.equal(url.pathname, "/rest/v1/files", "Lifecycle demo must query only files");
        url.searchParams.set("owner_id", `eq.${owner}`);
        return fetch(new Request(url, request));
      } },
    });
    const now = Date.now();
    const statuses = ["available", "deleting", "pending", "pending", "deleting"] as const;
    const fixtures = statuses.map((status, index) => ({
      id: randomUUID(), owner_id: owner, provider: "minio", object_key: `${owner}/${randomUUID()}`,
      encrypted_name: "synthetic-opaque-name", size_bytes: 32, retention_days: 30, expected_reads: 0, status,
      expires_at: new Date(now + (index === 0 ? -60000 : 86400000)).toISOString(),
      created_at: new Date(now - (index === 2 ? 25 * 3600000 : 0)).toISOString(),
      updated_at: new Date(now - (index === 1 ? 16 * 60000 : 0)).toISOString(),
    }));
    for (const file of fixtures) await storage.send(new PutObjectCommand({ Bucket: bucket, Key: file.object_key, Body: randomBytes(32) }));
    const inserted = await admin.from("files").insert(fixtures); assert(!inserted.error, "Fixture insert failed");
    const keys = await admin.from("file_keys").insert(fixtures.map(f => ({ file_id: f.id, wrapped_key: "synthetic-wrapped-key", iv: "synthetic-iv" }))); assert(!keys.error);
    record("ready", { commit, environment: "local MinIO + real Supabase, disposable owner only", objects: fixtures.length });
    const store = createSupabaseStore(scoped);
    const deps = { store, timeBudgetMs: 20000, deleteObject: (provider: "minio" | "b2" | "r2", key: string) => deleteObject(provider, key, { timeoutMs: 1500 }), log: (line: string) => events.push(JSON.parse(line)) };
    docker("stop", "--time", "1", container);
    const failed = await executeLifecycleRun(deps);
    assert.deepEqual(failed, { scanned: 3, deleted: 0, failed: 3 });
    const status = await getLifecycleStatus({ store: createSupabaseStatusStore(scoped) });
    assert.equal(status.counts.delete_failed, 3);
    const retainedKeys = await admin.from("file_keys").select("file_id").in("file_id", fixtures.map(f => f.id));
    assert(!retainedKeys.error); assert.equal(retainedKeys.data!.length, 5);
    record("provider-stopped", { result: failed, monitoring: status, retainedKeys: 5 });
    docker("start", container);
    for (let n = 0; n < 60; n++) {
      let healthy = false; try { healthy = (await fetch(endpoint + "/minio/health/live")).ok; } catch { /* Restarting. */ }
      if (healthy) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const recovered = await executeLifecycleRun(deps);
    assert.deepEqual(recovered, { scanned: 3, deleted: 3, failed: 0 });
    for (const file of fixtures.slice(0, 3)) {
      await assert.rejects(storage.send(new HeadObjectCommand({ Bucket: bucket, Key: file.object_key })), (err: unknown) => (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404);
    }
    const remaining = await scoped.from("files").select("id,status"); assert(!remaining.error);
    assert.deepEqual(remaining.data!.map(f => f.status).sort(), ["deleting", "pending"]);
    const remainingKeys = await admin.from("file_keys").select("file_id").in("file_id", fixtures.map(f => f.id));
    assert(!remainingKeys.error); assert.equal(remainingKeys.data!.length, 2);
    record("provider-restored", { result: recovered, remainingActiveUploads: 1, remainingActiveDeletions: 1, remainingKeys: 2 });
    passed = true;
  } finally {
    const cleanupErrors: string[] = [];
    let containerRemoved = false;
    let accountRemoved = false;
    try { if (createdContainer) { docker("rm", "--force", container); containerRemoved = true; } }
    catch { cleanupErrors.push("container"); }
    try { if (owner) { const result = await admin.auth.admin.deleteUser(owner); assert(!result.error); accountRemoved = true; } }
    catch { cleanupErrors.push("account"); }
    storage.destroy();
    record("cleaned", { disposableContainerRemoved: containerRemoved, disposableAccountRemoved: accountRemoved });
    mkdirSync("evaluation/evidence", { recursive: true });
    writeFileSync("evaluation/evidence/lifecycle-operations.json", JSON.stringify({ commit, passed: passed && !cleanupErrors.length, events }, null, 2) + "\n");
    assert.equal(cleanupErrors.length, 0, "Inspect disposable operations resources; cleanup failed");
  }
}
main().catch(err => { console.error("Operational check failed:", err instanceof Error ? err.name : "UnknownError"); process.exitCode = 1; });
