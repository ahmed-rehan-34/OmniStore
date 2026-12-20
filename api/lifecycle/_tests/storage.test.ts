import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
} from "@aws-sdk/client-s3";
import {
  deleteObject,
  type S3SendClient,
  type StorageS3Command,
} from "../_lib/storage";
import { executeLifecycleRun, type LifecycleStore } from "../run";

test("1. b2 deletes all 3 versions and 1 delete marker by VersionId and verifies empty", async () => {
  const deleted: Array<{ key?: string; versionId?: string }> = [];
  let listCall = 0;

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCall += 1;
        assert.equal(cmd.input.Bucket, "b2-bucket");
        assert.equal(cmd.input.Prefix, "user-1/file-a");
        if (listCall === 1) {
          return {
            IsTruncated: false,
            Versions: [
              { Key: "user-1/file-a", VersionId: "v1" },
              { Key: "user-1/file-a", VersionId: "v2" },
              { Key: "user-1/file-a", VersionId: "v3" },
            ],
            DeleteMarkers: [{ Key: "user-1/file-a", VersionId: "dm1" }],
          } satisfies Partial<ListObjectVersionsCommandOutput>;
        }
        return { IsTruncated: false, Versions: [], DeleteMarkers: [] };
      }

      assert.ok(cmd instanceof DeleteObjectCommand);
      deleted.push({ key: cmd.input.Key, versionId: cmd.input.VersionId });
      return {};
    },
  };

  await deleteObject("b2", "user-1/file-a", { client, bucket: "b2-bucket" });

  assert.equal(listCall, 2);
  assert.deepEqual(deleted, [
    { key: "user-1/file-a", versionId: "v1" },
    { key: "user-1/file-a", versionId: "v2" },
    { key: "user-1/file-a", versionId: "v3" },
    { key: "user-1/file-a", versionId: "dm1" },
  ]);
});

test("2. another key sharing the prefix is never deleted", async () => {
  const deleted: Array<{ key?: string; versionId?: string }> = [];
  let listCall = 0;

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCall += 1;
        if (listCall === 1) {
          return {
            IsTruncated: false,
            Versions: [
              { Key: "user-1/file", VersionId: "v-exact" },
              { Key: "user-1/file2", VersionId: "v-other-1" },
            ],
            DeleteMarkers: [
              { Key: "user-1/file-copy", VersionId: "dm-other-2" },
            ],
          };
        }
        return {
          IsTruncated: false,
          Versions: [{ Key: "user-1/file2", VersionId: "v-other-1" }],
          DeleteMarkers: [{ Key: "user-1/file-copy", VersionId: "dm-other-2" }],
        };
      }

      deleted.push({ key: cmd.input.Key, versionId: cmd.input.VersionId });
      return {};
    },
  };

  await deleteObject("b2", "user-1/file", { client, bucket: "b2-bucket" });

  assert.equal(listCall, 2);
  assert.deepEqual(deleted, [{ key: "user-1/file", versionId: "v-exact" }]);
});

test("3. pagination across 2 pages deletes all exact-match versions", async () => {
  const listInputs: Array<{ keyMarker?: string; versionIdMarker?: string }> =
    [];
  const deletedVersionIds: Array<string | undefined> = [];
  let listCall = 0;

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCall += 1;
        listInputs.push({
          keyMarker: cmd.input.KeyMarker,
          versionIdMarker: cmd.input.VersionIdMarker,
        });
        if (listCall === 1) {
          return {
            IsTruncated: true,
            NextKeyMarker: "user-1/doc",
            NextVersionIdMarker: "v1",
            Versions: [{ Key: "user-1/doc", VersionId: "v1" }],
          };
        }
        if (listCall === 2) {
          return {
            IsTruncated: false,
            Versions: [{ Key: "user-1/doc", VersionId: "v2" }],
            DeleteMarkers: [{ Key: "user-1/doc", VersionId: "dm2" }],
          };
        }
        return { IsTruncated: false, Versions: [], DeleteMarkers: [] };
      }

      deletedVersionIds.push(cmd.input.VersionId);
      return {};
    },
  };

  await deleteObject("b2", "user-1/doc", { client, bucket: "b2-bucket" });

  assert.equal(listCall, 3);
  assert.deepEqual(listInputs, [
    { keyMarker: undefined, versionIdMarker: undefined },
    { keyMarker: "user-1/doc", versionIdMarker: "v1" },
    { keyMarker: undefined, versionIdMarker: undefined },
  ]);
  assert.deepEqual(deletedVersionIds, ["v1", "v2", "dm2"]);
});

test("4. throws if any exact-match version or delete marker remains after deletion", async () => {
  let listCall = 0;

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCall += 1;
        if (listCall === 1) {
          return {
            IsTruncated: false,
            Versions: [{ Key: "user-1/stubborn", VersionId: "v1" }],
          };
        }
        return {
          IsTruncated: false,
          Versions: [{ Key: "user-1/stubborn", VersionId: "v1" }],
        };
      }
      return {};
    },
  };

  await assert.rejects(
    () => deleteObject("b2", "user-1/stubborn", { client, bucket: "b2-bucket" }),
    /versions remain/i
  );
});

test("5. NoSuchVersion on one version delete is tolerated", async () => {
  const deletedVersionIds: Array<string | undefined> = [];
  let listCall = 0;

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        listCall += 1;
        if (listCall === 1) {
          return {
            IsTruncated: false,
            Versions: [
              { Key: "user-1/race", VersionId: "v1" },
              { Key: "user-1/race", VersionId: "v2" },
            ],
          };
        }
        return { IsTruncated: false, Versions: [], DeleteMarkers: [] };
      }

      deletedVersionIds.push(cmd.input.VersionId);
      if (cmd.input.VersionId === "v1") {
        const err = new Error("NoSuchVersion") as Error & { Code: string };
        err.Code = "NoSuchVersion";
        throw err;
      }
      return {};
    },
  };

  await deleteObject("b2", "user-1/race", { client, bucket: "b2-bucket" });
  assert.deepEqual(deletedVersionIds, ["v1", "v2"]);
});

test("6. minio falls back to plain delete when versioning is unsupported", async () => {
  const calls: string[] = [];

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        calls.push("list");
        const err = new Error("Not implemented") as Error & {
          name: string;
          $metadata: { httpStatusCode: number };
        };
        err.name = "NotImplemented";
        err.$metadata = { httpStatusCode: 501 };
        throw err;
      }

      calls.push(`delete:${cmd.input.Key}:${cmd.input.VersionId ?? "plain"}`);
      return {};
    },
  };

  await deleteObject("minio", "user-1/local", {
    client,
    bucket: "omnistore-dev",
  });

  assert.deepEqual(calls, ["list", "delete:user-1/local:plain"]);
});

test("7. r2 uses plain delete only without calling ListObjectVersions", async () => {
  const calls: string[] = [];

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        calls.push("list");
        throw new Error("ListObjectVersions should not be called for r2");
      }

      calls.push(`delete:${cmd.input.Key}:${cmd.input.VersionId ?? "plain"}`);
      return {};
    },
  };

  await deleteObject("r2", "user-1/r2-obj", { client, bucket: "r2-bucket" });
  assert.deepEqual(calls, ["delete:user-1/r2-obj:plain"]);
});

test("8. midway delete failure throws so lifecycle run marks delete_failed and keeps DB row", async () => {
  let deletedRow = false;
  let markedFailed = false;
  const logs: string[] = [];

  const store: LifecycleStore = {
    async prepareCleanup() {},
    async fetchBatch() {
      return [
        {
          id: "file-midway-fail",
          provider: "b2",
          object_key: "user-1/secret-midway-key",
          status: "expired",
        },
      ];
    },
    async claimForDeletion() {
      return true;
    },
    async deleteFileRow() {
      deletedRow = true;
    },
    async markDeleteFailed() {
      markedFailed = true;
    },
  };

  const client: S3SendClient = {
    async send(cmd: StorageS3Command) {
      if (cmd instanceof ListObjectVersionsCommand) {
        return {
          IsTruncated: false,
          Versions: [
            { Key: "user-1/secret-midway-key", VersionId: "v-secret-1" },
            { Key: "user-1/secret-midway-key", VersionId: "v-secret-2" },
          ],
        };
      }
      if (cmd.input.VersionId === "v-secret-2") {
        const err = new Error("B2 internal error");
        err.name = "InternalError";
        throw err;
      }
      return {};
    },
  };

  const result = await executeLifecycleRun({
    store,
    deleteObject: (provider, key) =>
      deleteObject(provider, key, { client, bucket: "b2-bucket" }),
    log: (line) => logs.push(line),
  });

  assert.deepEqual(result, { scanned: 1, deleted: 0, failed: 1 });
  assert.equal(deletedRow, false);
  assert.equal(markedFailed, true);
  const joinedLogs = logs.join("\n");
  assert.equal(joinedLogs.includes("secret-midway-key"), false);
  assert.equal(joinedLogs.includes("v-secret-1"), false);
  assert.equal(joinedLogs.includes("v-secret-2"), false);
});

test("9. unresolved storage request times out and rejects", async () => {
  const client: S3SendClient = {
    send: () => new Promise(() => {}),
  };

  await assert.rejects(
    () =>
      deleteObject("r2", "user-1/never-finishes", {
        client,
        bucket: "r2-bucket",
        timeoutMs: 5,
      }),
    (err: unknown) =>
      err instanceof Error &&
      err.name === "S3RequestTimeoutError" &&
      /timed out after 5ms/.test(err.message)
  );
});
