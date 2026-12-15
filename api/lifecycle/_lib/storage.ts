import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Provider } from "../../../shared/src/index";

export interface S3SendClient {
  send(command: DeleteObjectCommand): Promise<unknown>;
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
}

interface ProviderEnvSpec {
  endpointVar: string;
  bucketVar: string;
  accessKeyVar: string;
  secretKeyVar: string;
  forcePathStyle: boolean;
  resolveRegion: (endpoint: string) => string;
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
export function createS3Client(config: ProviderStorageConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const candidate = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === "NoSuchKey" ||
    candidate.name === "NotFound" ||
    candidate.Code === "NoSuchKey" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

/**
 * Deletes an object from the target storage provider.
 * Treats already-missing objects (NoSuchKey / 404) as success.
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

  if (!client || !bucket) {
    const config = getProviderConfig(provider);
    bucket ??= config.bucket;
    client ??= createS3Client(config);
  }

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      })
    );
  } catch (err) {
    if (isNotFoundError(err)) {
      return;
    }
    throw err;
  }
}
