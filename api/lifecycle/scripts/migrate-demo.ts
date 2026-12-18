import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { migrateObject } from "../_lib/migrate";
import { createS3Client, getProviderConfig } from "../_lib/storage";

const DEFAULT_TARGET_BUCKET = "omnistore-migrated";

function loadLocalEnvFile(): void {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) {
    return;
  }
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

function isBucketMissingError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const candidate = err as {
    name?: unknown;
    Code?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return (
    candidate.name === "NotFound" ||
    candidate.name === "NoSuchBucket" ||
    candidate.Code === "NoSuchBucket" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

async function ensureBucket(client: S3Client, bucket: string): Promise<void> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`[demo] Target bucket "${bucket}" already exists.`);
  } catch (err) {
    if (!isBucketMissingError(err)) {
      throw err;
    }
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`[demo] Created target bucket "${bucket}".`);
  }
}

async function main(): Promise<void> {
  loadLocalEnvFile();

  const dryRun = process.argv.includes("--dry-run");
  const minioConfig = getProviderConfig("minio");
  const targetBucket =
    process.env.MINIO_MIGRATION_TARGET_BUCKET?.trim() || DEFAULT_TARGET_BUCKET;

  const sourceClient = createS3Client(minioConfig);
  const targetClient = createS3Client({
    ...minioConfig,
    bucket: targetBucket,
  });

  console.log("=== OmniStore Local Migration Demo ===");
  console.log(`Source bucket : ${minioConfig.bucket}`);
  console.log(`Target bucket : ${targetBucket}`);
  console.log(`Dry run       : ${dryRun ? "yes" : "no"}`);

  await ensureBucket(targetClient, targetBucket);

  const objectKey = `demo/migration-${Date.now()}.bin`;
  const syntheticPayload = randomBytes(4096);
  await sourceClient.send(
    new PutObjectCommand({
      Bucket: minioConfig.bucket,
      Key: objectKey,
      Body: syntheticPayload,
      ContentLength: syntheticPayload.byteLength,
    })
  );
  console.log(
    `[demo] Uploaded synthetic object "${objectKey}" (${syntheticPayload.byteLength} bytes).`
  );

  const result = await migrateObject(
    {
      source: {
        provider: "minio",
        bucket: minioConfig.bucket,
        endpoint: minioConfig.endpoint,
      },
      target: {
        provider: "minio",
        bucket: targetBucket,
        endpoint: minioConfig.endpoint,
      },
      objectKey,
      dryRun,
    },
    {
      sourceClient,
      targetClient,
      log: (line) => console.log(line),
      updateRecord: (update) => {
        console.log(
          `[demo] Simulated DB update (no Supabase write): key=${update.objectKey}, ` +
            `provider=${update.fromProvider}->${update.toProvider}, ` +
            `bucket=${update.fromBucket}->${update.toBucket} ` +
            `(note: public.files tracks provider, not bucket)`
        );
      },
    }
  );

  console.log("--- Migration Result ---");
  console.log(`Source SHA-256 : ${result.sourceSha256}`);
  console.log(`Target SHA-256 : ${result.targetSha256}`);
  console.log(`Match          : ${result.hashesMatch ? "yes" : "no"}`);
  console.log(`Source deleted : ${result.sourceDeleted ? "yes" : "no"}`);
  console.log(
    `Timings (ms)   : read=${result.timingsMs.readSource}, write=${result.timingsMs.writeTarget}, ` +
      `verify=${result.timingsMs.verifyTarget}, update=${result.timingsMs.updateRecord}, ` +
      `delete=${result.timingsMs.deleteSource}, total=${result.timingsMs.total}`
  );
}

main().catch((err) => {
  const name = err instanceof Error ? err.name : "Error";
  const message = err instanceof Error ? err.message : "Migration demo failed";
  console.error(`[demo] Failed (${name}): ${message}`);
  process.exitCode = 1;
});
