import {
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  type ListObjectVersionsCommandOutput,
  S3Client,
} from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import type { Provider } from "../../../shared/src/index";

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

export type StorageS3Command = DeleteObjectCommand | ListObjectVersionsCommand;

export interface S3SendClient {
  send(command: StorageS3Command): Promise<unknown>;
}

export interface ProviderStorageConfig {
  provider: Provider;
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  forcePathStyle: boolean;
}

export interface DeleteObjectOptions {
  client?: S3SendClient;
  bucket?: string;
  timeoutMs?: number;
}

interface ProviderEnvSpec {
  endpointVar: string;
  bucketVar: string;
  accessKeyVar: string;
  secretKeyVar: string;
  forcePathStyle: boolean;
  resolveRegion: (endpoint: string) => string;
}

interface ObjectVersionTarget {
  versionId?: string;
}

const PROVIDER_ENV_SPECS: Record<Provider, ProviderEnvSpec> = {
  minio: {
    endpointVar: "MINIO_ENDPOINT",
    bucketVar: "MINIO_BUCKET",
    accessKeyVar: "MINIO_ACCESS_KEY",
    secretKeyVar: "MINIO_SECRET_KEY",
    forcePathStyle: true,
    resolveRegion: () => "us-east-1",
  },
  b2: {
    endpointVar: "B2_ENDPOINT",
    bucketVar: "B2_BUCKET",
    accessKeyVar: "B2_KEY_ID",
    secretKeyVar: "B2_APP_KEY",
    forcePathStyle: false,
    resolveRegion: inferB2Region,
  },
  r2: {
    endpointVar: "R2_ENDPOINT",
    bucketVar: "R2_BUCKET",
    accessKeyVar: "R2_ACCESS_KEY_ID",
    secretKeyVar: "R2_SECRET_ACCESS_KEY",
    forcePathStyle: false,
    resolveRegion: () => "auto",
  },
};

function inferB2Region(endpoint: string): string {
  const match = /^https?:\/\/s3\.([a-z0-9-]+)\.backblazeb2\.com/i.exec(endpoint);
  return match ? match[1] : "us-east-1";
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getProviderSpec(provider: Provider): ProviderEnvSpec {
  if (!Object.prototype.hasOwnProperty.call(PROVIDER_ENV_SPECS, provider)) {
    throw new Error(`Unsupported storage provider: ${String(provider)}`);
  }
  return PROVIDER_ENV_SPECS[provider];
}

/**
 * Reads and validates S3-compatible connection settings for a storage provider
 * from environment variables without ever exposing secret values in errors.
 */
export function getProviderConfig(provider: Provider): ProviderStorageConfig {
  const spec = getProviderSpec(provider);
  const endpoint = requireEnv(spec.endpointVar);
  const bucket = requireEnv(spec.bucketVar);
  const accessKeyId = requireEnv(spec.accessKeyVar);
  const secretAccessKey = requireEnv(spec.secretKeyVar);

  return {
    provider,
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: spec.resolveRegion(endpoint),
    forcePathStyle: spec.forcePathStyle,
  };
}

/** Creates an S3Client configured for the given provider settings. */
export function createS3Client(
  config: ProviderStorageConfig,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    requestHandler: new NodeHttpHandler({
      connectionTimeout: timeoutMs,
      requestTimeout: timeoutMs,
    }),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function withRequestTimeout(
  client: S3SendClient,
  timeoutMs: number
): S3SendClient {
  return {
    send(command: StorageS3Command): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => {
            const error = new Error(
              `S3 request timed out after ${timeoutMs}ms`
            );
            error.name = "S3RequestTimeoutError";
            reject(error);
          },
          timeoutMs
        );

        try {
          client.send(command).then(
            (value) => {
              clearTimeout(timer);
              resolve(value);
            },
            (error: unknown) => {
              clearTimeout(timer);
              reject(error);
            }
          );
        } catch (error) {
          clearTimeout(timer);
          reject(error);
        }
      });
    },
  };
}

function getErrorCodeOrName(err: unknown): {
  name?: string;
  code?: string;
  statusCode?: number;
  message?: string;
} {
  if (!err || typeof err !== "object") {
    return {};
  }
  const candidate = err as {
    name?: unknown;
    Code?: unknown;
    message?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return {
    name: typeof candidate.name === "string" ? candidate.name : undefined,
    code: typeof candidate.Code === "string" ? candidate.Code : undefined,
    statusCode:
      typeof candidate.$metadata?.httpStatusCode === "number"
        ? candidate.$metadata.httpStatusCode
        : undefined,
    message:
      typeof candidate.message === "string" ? candidate.message : undefined,
  };
}

function isNotFoundError(err: unknown): boolean {
  const { name, code } = getErrorCodeOrName(err);
  return (
    name === "NoSuchKey" ||
    name === "NoSuchVersion" ||
    name === "NotFound" ||
    code === "NoSuchKey" ||
    code === "NoSuchVersion" ||
    code === "NotFound"
  );
}

function isVersioningUnsupportedError(err: unknown): boolean {
  const { name, code, statusCode, message } = getErrorCodeOrName(err);
  if (name === "NoSuchBucket" || code === "NoSuchBucket") {
    return false;
  }
  const unsupportedCodes = new Set([
    "NotImplemented",
    "UnsupportedOperation",
    "MethodNotAllowed",
    "VersioningNotSupported",
    "VersioningNotEnabled",
  ]);
  if (
    (name && unsupportedCodes.has(name)) ||
    (code && unsupportedCodes.has(code)) ||
    statusCode === 501
  ) {
    return true;
  }
  if (message) {
    return (
      /versioning.*(not\s+(supported|enabled|available)|unsupported)/i.test(
        message
      ) || /not\s+implemented/i.test(message)
    );
  }
  return false;
}

async function deleteSingleObject(
  client: S3SendClient,
  bucket: string,
  objectKey: string,
  versionId?: string
): Promise<void> {
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        ...(versionId !== undefined ? { VersionId: versionId } : {}),
      })
    );
  } catch (err) {
    if (isNotFoundError(err)) {
      return;
    }
    throw err;
  }
}

async function listExactObjectVersions(
  client: S3SendClient,
  bucket: string,
  objectKey: string
): Promise<ObjectVersionTarget[]> {
  const targets: ObjectVersionTarget[] = [];
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;

  while (true) {
    const response = (await client.send(
      new ListObjectVersionsCommand({
        Bucket: bucket,
        Prefix: objectKey,
        ...(keyMarker !== undefined ? { KeyMarker: keyMarker } : {}),
        ...(versionIdMarker !== undefined
          ? { VersionIdMarker: versionIdMarker }
          : {}),
      })
    )) as ListObjectVersionsCommandOutput;

    for (const version of response.Versions ?? []) {
      if (version.Key === objectKey) {
        targets.push({ versionId: version.VersionId });
      }
    }

    for (const marker of response.DeleteMarkers ?? []) {
      if (marker.Key === objectKey) {
        targets.push({ versionId: marker.VersionId });
      }
    }

    if (!response.IsTruncated) {
      break;
    }

    if (!response.NextKeyMarker && !response.NextVersionIdMarker) {
      throw new Error(
        "Truncated ListObjectVersions response missing pagination markers"
      );
    }

    keyMarker = response.NextKeyMarker;
    versionIdMarker = response.NextVersionIdMarker;
  }

  return targets;
}

async function deleteAllVersions(
  provider: "b2" | "minio",
  client: S3SendClient,
  bucket: string,
  objectKey: string
): Promise<void> {
  let targets: ObjectVersionTarget[];
  try {
    targets = await listExactObjectVersions(client, bucket, objectKey);
  } catch (err) {
    if (provider === "minio" && isVersioningUnsupportedError(err)) {
      await deleteSingleObject(client, bucket, objectKey);
      return;
    }
    throw err;
  }

  if (targets.length === 0) {
    return;
  }

  for (const target of targets) {
    await deleteSingleObject(client, bucket, objectKey, target.versionId);
  }

  const remaining = await listExactObjectVersions(client, bucket, objectKey);
  if (remaining.length > 0) {
    throw new Error("Object versions remain after deletion");
  }
}

/**
 * Deletes an object (and all of its stored versions/delete markers on B2 and MinIO)
 * from the target storage provider. Treats NoSuchKey/NoSuchVersion/NotFound as success.
 */
export async function deleteObject(
  provider: Provider,
  objectKey: string,
  options: DeleteObjectOptions = {}
): Promise<void> {
  if (!objectKey) {
    throw new Error("objectKey must be a non-empty string");
  }

  let client = options.client;
  let bucket = options.bucket;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("timeoutMs must be a positive finite number");
  }

  if (!client || !bucket) {
    const config = getProviderConfig(provider);
    bucket ??= config.bucket;
    client ??= createS3Client(config);
  }
  client = withRequestTimeout(client, timeoutMs);

  if (provider === "r2") {
    // R2 versioning behaviour unverified
    await deleteSingleObject(client, bucket, objectKey);
    return;
  }

  await deleteAllVersions(provider, client, bucket, objectKey);
}
