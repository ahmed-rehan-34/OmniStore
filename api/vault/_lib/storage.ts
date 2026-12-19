import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import type { Provider } from "../../../shared/src/index";
import {
  getProviderConfig,
  type ProviderStorageConfig,
} from "../../lifecycle/_lib/storage";

const REQUEST_TIMEOUT_MS = 10_000;
export const UPLOAD_URL_TTL_SECONDS = 900;
export const DOWNLOAD_URL_TTL_SECONDS = 300;

// WHEN_REQUIRED stops newer SDK versions from adding checksum parameters that
// browsers can't satisfy and that B2/R2/MinIO may reject on presigned URLs.
function createClient(config: ProviderStorageConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler: new NodeHttpHandler({
      connectionTimeout: REQUEST_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
    }),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

export interface PresignedUpload {
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
}

/**
 * Creates a presigned PUT URL. The signature covers Content-Length, so the
 * browser can only upload exactly sizeBytes. Signing is local (no network call).
 */
export async function presignUpload(
  provider: Provider,
  objectKey: string,
  sizeBytes: number
): Promise<PresignedUpload> {
  const config = getProviderConfig(provider);
  const client = createClient(config);
  try {
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: objectKey,
        ContentLength: sizeBytes,
      }),
      {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
        signableHeaders: new Set(["content-length"]),
      }
    );
    return { uploadUrl, uploadHeaders: {} };
  } finally {
    client.destroy();
  }
}

/**
 * Creates a short-lived presigned GET URL for an object. Signing is local
 * (no network call), so it does not check that the object exists; callers
 * should only pass keys of files whose status is `available`.
 */
export async function presignDownload(
  provider: Provider,
  objectKey: string
): Promise<string> {
  const config = getProviderConfig(provider);
  const client = createClient(config);
  try {
    return await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: config.bucket, Key: objectKey }),
      { expiresIn: DOWNLOAD_URL_TTL_SECONDS }
    );
  } finally {
    client.destroy();
  }
}

export type HeadResult =
  | { exists: false }
  | { exists: true; sizeBytes: number };

function isMissing(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e?.name === "NotFound" ||
    e?.name === "NoSuchKey" ||
    e?.$metadata?.httpStatusCode === 404
  );
}

/**
 * Checks whether an object exists and returns its size. Only a genuine
 * "not found" returns exists:false; any other failure (403, timeout,
 * missing bucket) throws so the caller never treats it as "not uploaded".
 */
export async function headObject(
  provider: Provider,
  objectKey: string
): Promise<HeadResult> {
  const config = getProviderConfig(provider);
  const client = createClient(config);
  try {
    const out = await client.send(
      new HeadObjectCommand({ Bucket: config.bucket, Key: objectKey })
    );
    return { exists: true, sizeBytes: out.ContentLength ?? 0 };
  } catch (err) {
    if (isMissing(err)) return { exists: false };
    throw err;
  } finally {
    client.destroy();
  }
}