import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, test } from "node:test";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  MAX_DEMO_MIGRATION_BYTES,
  migrateObject,
  type MigrationS3Command,
  type S3MigrationClient,
} from "../_lib/migrate";

const originalAllowCloud = process.env.MIGRATION_ALLOW_CLOUD;

after(() => {
  if (originalAllowCloud === undefined) delete process.env.MIGRATION_ALLOW_CLOUD;
  else process.env.MIGRATION_ALLOW_CLOUD = originalAllowCloud;
});

function createNotFoundError(name: "NoSuchKey" | "NotFound"): Error {
  const err = new Error(name) as Error & { name: string };
  err.name = name;
  return err;
}

function makeMockClients(options: {
  sourceBytes?: Buffer;
  sourceContentLength?: number;
  corruptTargetOnRead?: boolean;
  failTargetWrite?: boolean;
  events?: string[];
}) {
  const events = options.events ?? [];
  const sourceStore = new Map<string, Buffer>();
  const targetStore = new Map<string, Buffer>();

  if (options.sourceBytes) {
    sourceStore.set("demo/test.bin", options.sourceBytes);
  }

  const sourceClient: S3MigrationClient = {
    async send(cmd: MigrationS3Command) {
      if (cmd instanceof GetObjectCommand) {
        events.push(`source:get:${cmd.input.Key}`);
        const data = sourceStore.get(cmd.input.Key!);
        if (!data) throw createNotFoundError("NoSuchKey");
        return {
          Body: data,
          ContentLength: options.sourceContentLength ?? data.byteLength,
        };
      }
      if (cmd instanceof ListObjectVersionsCommand) {
        events.push(`source:list:${cmd.input.Prefix}`);
        const exists = sourceStore.has(cmd.input.Prefix!);
        return {
          IsTruncated: false,
          Versions: exists
            ? [{ Key: cmd.input.Prefix!, VersionId: "v1" }]
            : [],
          DeleteMarkers: [],
        };
      }
      if (cmd instanceof DeleteObjectCommand) {
        events.push(`source:delete:${cmd.input.Key}:${cmd.input.VersionId}`);
        sourceStore.delete(cmd.input.Key!);
        return {};
      }
      if (cmd instanceof HeadObjectCommand) {
        events.push(`source:head:${cmd.input.Key}`);
        if (!sourceStore.has(cmd.input.Key!)) {
          throw createNotFoundError("NotFound");
        }
        return {};
      }
      throw new Error("Unexpected source command");
    },
  };

  const targetClient: S3MigrationClient = {
    async send(cmd: MigrationS3Command) {
      if (cmd instanceof PutObjectCommand) {
        events.push(`target:put:${cmd.input.Key}`);
        if (options.failTargetWrite) {
          throw new Error("Simulated target write failure");
        }
        const buf = Buffer.from(cmd.input.Body as Uint8Array);
        targetStore.set(cmd.input.Key!, buf);
        return {};
      }
      if (cmd instanceof GetObjectCommand) {
        events.push(`target:get:${cmd.input.Key}`);
        const data = targetStore.get(cmd.input.Key!);
        if (!data) throw createNotFoundError("NoSuchKey");
        if (options.corruptTargetOnRead) {
          return { Body: Buffer.from("corrupted-bytes"), ContentLength: 15 };
        }
        return { Body: data, ContentLength: data.byteLength };
      }
      if (cmd instanceof DeleteObjectCommand) {
        events.push(`target:delete:${cmd.input.Key}`);
        targetStore.delete(cmd.input.Key!);
        return {};
      }
      throw new Error("Unexpected target command");
    },
  };

  return { sourceClient, targetClient, sourceStore, targetStore };
}

test("1. happy path copies, verifies SHA-256, updates record, and deletes source AFTER verification", async () => {
  const payload = Buffer.from("synthetic-encrypted-bytes-12345");
  const expectedSha = createHash("sha256").update(payload).digest("hex");
  const events: string[] = [];
  const { sourceClient, targetClient, sourceStore, targetStore } =
    makeMockClients({ sourceBytes: payload, events });

  const result = await migrateObject(
    {
      source: {
        provider: "minio",
        bucket: "omnistore-dev",
        endpoint: "http://127.0.0.1:9000",
      },
      target: {
        provider: "minio",
        bucket: "omnistore-migrated",
        endpoint: "http://127.0.0.1:9000",
      },
      objectKey: "demo/test.bin",
    },
    {
      sourceClient,
      targetClient,
      updateRecord: (u) => {
        events.push(`record:update:${u.toBucket}:${u.sha256}`);
      },
    }
  );

  assert.equal(result.hashesMatch, true);
  assert.equal(result.sourceSha256, expectedSha);
  assert.equal(result.targetSha256, expectedSha);
  assert.equal(result.recordUpdated, true);
  assert.equal(result.sourceDeleted, true);
  assert.equal(sourceStore.has("demo/test.bin"), false);
  assert.deepEqual(targetStore.get("demo/test.bin"), payload);

  assert.deepEqual(events, [
    "source:get:demo/test.bin",
    "target:put:demo/test.bin",
    "target:get:demo/test.bin",
    `record:update:omnistore-migrated:${expectedSha}`,
    "source:list:demo/test.bin",
    "source:delete:demo/test.bin:v1",
    "source:list:demo/test.bin",
    "source:head:demo/test.bin",
  ]);
});

test("2. hash mismatch keeps source, removes partial target, and throws", async () => {
  const payload = Buffer.from("original-bytes");
  const events: string[] = [];
  const { sourceClient, targetClient, sourceStore, targetStore } =
    makeMockClients({
      sourceBytes: payload,
      corruptTargetOnRead: true,
      events,
    });

  let updateCalled = false;
  await assert.rejects(
    () =>
      migrateObject(
        {
          source: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000",
          },
          target: {
            provider: "minio",
            bucket: "omnistore-migrated",
            endpoint: "http://127.0.0.1:9000",
          },
          objectKey: "demo/test.bin",
        },
        {
          sourceClient,
          targetClient,
          updateRecord: () => {
            updateCalled = true;
          },
        }
      ),
    /SHA-256 mismatch/i
  );

  assert.equal(updateCalled, false);
  assert.equal(sourceStore.has("demo/test.bin"), true);
  assert.equal(targetStore.has("demo/test.bin"), false);
  assert.equal(
    events.some((e) => e.startsWith("source:delete:")),
    false
  );
  assert.ok(events.includes("target:delete:demo/test.bin"));
});

test("3. target write failure does not delete source", async () => {
  const payload = Buffer.from("original-bytes");
  const events: string[] = [];
  const { sourceClient, targetClient, sourceStore } = makeMockClients({
    sourceBytes: payload,
    failTargetWrite: true,
    events,
  });

  await assert.rejects(
    () =>
      migrateObject(
        {
          source: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000",
          },
          target: {
            provider: "minio",
            bucket: "omnistore-migrated",
            endpoint: "http://127.0.0.1:9000",
          },
          objectKey: "demo/test.bin",
        },
        { sourceClient, targetClient }
      ),
    /target write failure/i
  );

  assert.equal(sourceStore.has("demo/test.bin"), true);
  assert.equal(
    events.some((e) => e.startsWith("source:delete:")),
    false
  );
});

test("4. refuses same source/target, oversized objects (>50MB), and non-minio without MIGRATION_ALLOW_CLOUD=1", async () => {
  const { sourceClient, targetClient } = makeMockClients({
    sourceBytes: Buffer.from("ok"),
  });

  // Same bucket + endpoint refused
  await assert.rejects(
    () =>
      migrateObject(
        {
          source: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000/",
          },
          target: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000",
          },
          objectKey: "demo/test.bin",
        },
        { sourceClient, targetClient }
      ),
    /same bucket and endpoint/i
  );

  // Oversized object refused via ContentLength
  const oversizedMocks = makeMockClients({
    sourceBytes: Buffer.from("small-placeholder"),
    sourceContentLength: MAX_DEMO_MIGRATION_BYTES + 1,
  });
  await assert.rejects(
    () =>
      migrateObject(
        {
          source: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000",
          },
          target: {
            provider: "minio",
            bucket: "omnistore-migrated",
            endpoint: "http://127.0.0.1:9000",
          },
          objectKey: "demo/test.bin",
        },
        {
          sourceClient: oversizedMocks.sourceClient,
          targetClient: oversizedMocks.targetClient,
        }
      ),
    /size limit/i
  );

  // Non-minio provider refused without MIGRATION_ALLOW_CLOUD=1
  delete process.env.MIGRATION_ALLOW_CLOUD;
  await assert.rejects(
    () =>
      migrateObject(
        {
          source: {
            provider: "minio",
            bucket: "omnistore-dev",
            endpoint: "http://127.0.0.1:9000",
          },
          target: {
            provider: "b2",
            bucket: "b2-bucket",
            endpoint: "https://s3.us-west-004.backblazeb2.com",
          },
          objectKey: "demo/test.bin",
        },
        { sourceClient, targetClient }
      ),
    /MIGRATION_ALLOW_CLOUD=1/
  );
});

test("5. dry-run verifies hashes and stops without updating record or deleting source", async () => {
  const payload = Buffer.from("dry-run-bytes");
  const events: string[] = [];
  const { sourceClient, targetClient, sourceStore, targetStore } =
    makeMockClients({ sourceBytes: payload, events });

  let updateCalled = false;
  const result = await migrateObject(
    {
      source: {
        provider: "minio",
        bucket: "omnistore-dev",
        endpoint: "http://127.0.0.1:9000",
      },
      target: {
        provider: "minio",
        bucket: "omnistore-migrated",
        endpoint: "http://127.0.0.1:9000",
      },
      objectKey: "demo/test.bin",
      dryRun: true,
    },
    {
      sourceClient,
      targetClient,
      updateRecord: () => {
        updateCalled = true;
      },
    }
  );

  assert.equal(result.dryRun, true);
  assert.equal(result.hashesMatch, true);
  assert.equal(result.recordUpdated, false);
  assert.equal(result.sourceDeleted, false);
  assert.equal(updateCalled, false);
  assert.equal(sourceStore.has("demo/test.bin"), true);
  assert.equal(targetStore.has("demo/test.bin"), true);
  assert.equal(
    events.some((e) => e.startsWith("source:delete:")),
    false
  );
});
