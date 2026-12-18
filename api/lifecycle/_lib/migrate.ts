import { createHash } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { Provider } from "../../../shared/src/index";
import {
  createS3Client,
  deleteObject,
  getProviderConfig,
  type S3SendClient,
  type StorageS3Command,
} from "./storage";

export const MAX_DEMO_MIGRATION_BYTES = 50 * 1024 * 1024; // 50 MB

export type MigrationS3Command =
  | StorageS3Command
  | GetObjectCommand
  | PutObjectCommand
  | HeadObjectCommand;

export interface S3MigrationClient {
  send(command: MigrationS3Command): Promise<unknown>;
}

export interface MigrateEndpointTarget {
  provider: Provider;
  bucket: string;
  endpoint?: string;
}

export interface MigrateObjectOptions {
  source: MigrateEndpointTarget;
  target: MigrateEndpointTarget;
  objectKey: string;
  dryRun?: boolean;
  maxBytes?: number;
}

export interface MigrateRecordUpdate {
  objectKey: string;
  fromProvider: Provider;
  toProvider: Provider;
  fromBucket: string;
  toBucket: string;
  sha256: string;
  sizeBytes: number;
}

export interface MigrateObjectDeps {
  sourceClient?: S3MigrationClient;
  targetClient?: S3MigrationClient;
  updateRecord?: (update: MigrateRecordUpdate) => Promise<void> | void;
  deleteSourceObject?: (
    provider: Provider,
    objectKey: string,
    options?: { client?: S3SendClient; bucket?: string }
  ) => Promise<void>;
  log?: (line: string) => void;
  now?: () => number;
  allowCloud?: boolean;
}

export interface MigrateObjectResult {
  objectKey: string;
  sizeBytes: number;
  sourceSha256: string;
  targetSha256: string;
  hashesMatch: boolean;
  dryRun: boolean;
  recordUpdated: boolean;
  sourceDeleted: boolean;
  timingsMs: {
    readSource: number;
    writeTarget: number;
    verifyTarget: number;
    updateRecord: number;
    deleteSource: number;
    total: number;
  };
}

function normalizeEndpoint(endpoint?: string): string {
  return (endpoint ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function isObjectNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const candidate = err as {
    name?: unknown;
    Code?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return (
    candidate.name === "NoSuchKey" ||
    candidate.name === "NotFound" ||
    candidate.Code === "NoSuchKey" ||
    candidate.Code === "NotFound" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

async function bodyToBuffer(body: unknown, maxBytes: number): Promise<Buffer> {
  if (!body) {
    throw new Error("S3 GetObject response had an empty Body");
  }

  if (Buffer.isBuffer(body)) {
    if (body.byteLength > maxBytes) {
      throw new Error(`Object exceeds migration size limit (${maxBytes} bytes)`);
    }
    return body;
  }

  if (body instanceof Uint8Array) {
    if (body.byteLength > maxBytes) {
      throw new Error(`Object exceeds migration size limit (${maxBytes} bytes)`);
    }
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }

  if (
    typeof body === "object" &&
    "transformToByteArray" in body &&
    typeof (body as { transformToByteArray?: unknown }).transformToByteArray ===
      "function"
  ) {
    const arr = await (
      body as { transformToByteArray: () => Promise<Uint8Array> }
    ).transformToByteArray();
    if (arr.byteLength > maxBytes) {
      throw new Error(`Object exceeds migration size limit (${maxBytes} bytes)`);
    }
    return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  }

  if (
    typeof body === "object" &&
    Symbol.asyncIterator in (body as Record<symbol, unknown>)
  ) {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      const buf =
        typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        throw new Error(
          `Object exceeds migration size limit (${maxBytes} bytes)`
        );
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks, total);
  }

  throw new Error("Unsupported S3 Body stream type");
}

async function readObjectBytes(
  client: S3MigrationClient,
  bucket: string,
  objectKey: string,
  maxBytes: number
): Promise<Buffer> {
  const response = (await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: objectKey })
  )) as { Body?: unknown; ContentLength?: number };

  if (
    typeof response.ContentLength === "number" &&
    response.ContentLength > maxBytes
  ) {
    throw new Error(`Object exceeds migration size limit (${maxBytes} bytes)`);
  }

  return bodyToBuffer(response.Body, maxBytes);
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function removePartialTarget(
  client: S3MigrationClient,
  bucket: string,
  objectKey: string
): Promise<void> {
  try {
    await client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })
    );
  } catch {
    // Best-effort cleanup so the primary failure still surfaces.
  }
}

function resolveEndpointClient(
  target: MigrateEndpointTarget,
  injectedClient?: S3MigrationClient
): { client: S3MigrationClient; bucket: string; endpoint: string } {
  if (injectedClient) {
    return {
      client: injectedClient,
      bucket: target.bucket,
      endpoint: normalizeEndpoint(target.endpoint),
    };
  }
  const config = getProviderConfig(target.provider);
  const endpoint = target.endpoint?.trim() || config.endpoint;
  const bucket = target.bucket.trim() || config.bucket;
  const client = createS3Client({
    ...config,
    endpoint,
    bucket,
  });
  return {
    client,
    bucket,
    endpoint: normalizeEndpoint(endpoint),
  };
}

/**
 * Copies one object from source to target, verifies matching SHA-256 hashes,
 * invokes updateRecord, and only then deletes and confirms removal of the source.
 */
export async function migrateObject(
  opts: MigrateObjectOptions,
  deps: MigrateObjectDeps = {}
): Promise<MigrateObjectResult> {
  const nowFn = deps.now ?? (() => Date.now());
  const totalStart = nowFn();
  const log = deps.log ?? (() => {});
  const maxBytes = opts.maxBytes ?? MAX_DEMO_MIGRATION_BYTES;
  const dryRun = opts.dryRun === true;
  const deleteSourceFn = deps.deleteSourceObject ?? deleteObject;

  if (!opts.objectKey) {
    throw new Error("objectKey must be a non-empty string");
  }

  const allowCloud =
    deps.allowCloud ?? process.env.MIGRATION_ALLOW_CLOUD === "1";
  if (
    (opts.source.provider !== "minio" || opts.target.provider !== "minio") &&
    !allowCloud
  ) {
    throw new Error(
      "Non-minio provider migration refused; set MIGRATION_ALLOW_CLOUD=1 to allow"
    );
  }

  const source = resolveEndpointClient(opts.source, deps.sourceClient);
  const target = resolveEndpointClient(opts.target, deps.targetClient);

  if (
    source.bucket === target.bucket &&
    source.endpoint === target.endpoint
  ) {
    throw new Error(
      "Refusing migration: source and target use the same bucket and endpoint"
    );
  }

  // Step 2: read source object and compute SHA-256.
  const readStart = nowFn();
  const sourceBytes = await readObjectBytes(
    source.client,
    source.bucket,
    opts.objectKey,
    maxBytes
  );
  const sourceSha256 = sha256Hex(sourceBytes);
  const readSourceMs = Math.max(0, nowFn() - readStart);
  log(`[migrate] read source (${sourceBytes.byteLength} bytes, sha256=${sourceSha256})`);

  // Steps 3-5: copy to target, read back, and compare SHA-256.
  let writeTargetMs = 0;
  let verifyTargetMs = 0;
  let targetSha256 = "";

  try {
    const writeStart = nowFn();
    await target.client.send(
      new PutObjectCommand({
        Bucket: target.bucket,
        Key: opts.objectKey,
        Body: sourceBytes,
        ContentLength: sourceBytes.byteLength,
      })
    );
    writeTargetMs = Math.max(0, nowFn() - writeStart);
    log(`[migrate] wrote target bucket ${target.bucket}`);

    const verifyStart = nowFn();
    const targetBytes = await readObjectBytes(
      target.client,
      target.bucket,
      opts.objectKey,
      maxBytes
    );
    targetSha256 = sha256Hex(targetBytes);
    verifyTargetMs = Math.max(0, nowFn() - verifyStart);
    log(`[migrate] verified target (sha256=${targetSha256})`);

    if (sourceSha256 !== targetSha256) {
      throw new Error("SHA-256 mismatch between source and target object");
    }
  } catch (err) {
    await removePartialTarget(target.client, target.bucket, opts.objectKey);
    throw err;
  }

  if (dryRun) {
    log("[migrate] dry-run enabled: stopping after hash verification; source untouched");
    return {
      objectKey: opts.objectKey,
      sizeBytes: sourceBytes.byteLength,
      sourceSha256,
      targetSha256,
      hashesMatch: true,
      dryRun: true,
      recordUpdated: false,
      sourceDeleted: false,
      timingsMs: {
        readSource: readSourceMs,
        writeTarget: writeTargetMs,
        verifyTarget: verifyTargetMs,
        updateRecord: 0,
        deleteSource: 0,
        total: Math.max(0, nowFn() - totalStart),
      },
    };
  }

  // Step 6: update metadata record through injected callback.
  const updateStart = nowFn();
  if (deps.updateRecord) {
    await deps.updateRecord({
      objectKey: opts.objectKey,
      fromProvider: opts.source.provider,
      toProvider: opts.target.provider,
      fromBucket: source.bucket,
      toBucket: target.bucket,
      sha256: targetSha256,
      sizeBytes: sourceBytes.byteLength,
    });
  }
  const updateRecordMs = Math.max(0, nowFn() - updateStart);

  // Step 7: delete source using deleteObject (all versions) and confirm gone.
  const deleteStart = nowFn();
  await deleteSourceFn(opts.source.provider, opts.objectKey, {
    client: source.client,
    bucket: source.bucket,
  });

  let stillExists = false;
  try {
    await source.client.send(
      new HeadObjectCommand({ Bucket: source.bucket, Key: opts.objectKey })
    );
    stillExists = true;
  } catch (err) {
    if (!isObjectNotFoundError(err)) {
      throw err;
    }
  }

  if (stillExists) {
    throw new Error("Source object still exists after deletion");
  }
  const deleteSourceMs = Math.max(0, nowFn() - deleteStart);
  log(`[migrate] deleted source from ${source.bucket} and confirmed removal`);

  return {
    objectKey: opts.objectKey,
    sizeBytes: sourceBytes.byteLength,
    sourceSha256,
    targetSha256,
    hashesMatch: true,
    dryRun: false,
    recordUpdated: Boolean(deps.updateRecord),
    sourceDeleted: true,
    timingsMs: {
      readSource: readSourceMs,
      writeTarget: writeTargetMs,
      verifyTarget: verifyTargetMs,
      updateRecord: updateRecordMs,
      deleteSource: deleteSourceMs,
      total: Math.max(0, nowFn() - totalStart),
    },
  };
}
