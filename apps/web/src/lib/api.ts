import type {
  ConfirmUploadResponse,
  DeleteFileResponse,
  DownloadResponse,
  FileSummary,
  InitUploadRequest,
  InitUploadResponse,
  ListFilesResponse,
  VaultRecord,
} from "shared";
import { MAX_FILE_SIZE_BYTES } from "shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const text = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;
const date = (value: unknown): value is string =>
  text(value) && Number.isFinite(Date.parse(value));
// Optional cost comparison from Placement: every figure must be a finite number.
const costSummary = (value: unknown) =>
  object(value) &&
  text(value.pricesDated) &&
  ["fileCount", "omnistoreUsd", "allB2Usd", "allR2Usd", "allS3Usd"].every(
    (key) => typeof value[key] === "number" && Number.isFinite(value[key]),
  );
const provider = (value: unknown) =>
  value === "b2" || value === "r2" || value === "minio";
const statuses = new Set([
  "pending",
  "available",
  "expired",
  "deleting",
  "delete_failed",
]);

function vaultRecord(value: unknown): value is VaultRecord {
  return object(value) && text(value.kdfSalt) && text(value.wrappedVaultKey);
}
function fileSummary(value: unknown): value is FileSummary {
  return (
    object(value) &&
    text(value.id) &&
    text(value.encryptedName) &&
    typeof value.sizeBytes === "number" &&
    Number.isInteger(value.sizeBytes) &&
    value.sizeBytes > 0 &&
    value.sizeBytes <= MAX_FILE_SIZE_BYTES &&
    provider(value.provider) &&
    typeof value.status === "string" &&
    statuses.has(value.status) &&
    date(value.expiresAt) &&
    date(value.createdAt)
  );
}
function uploadResponse(value: unknown): value is InitUploadResponse {
  return (
    object(value) &&
    text(value.fileId) &&
    provider(value.provider) &&
    text(value.uploadUrl) &&
    typeof value.estimatedCostUsd === "number" &&
    Number.isFinite(value.estimatedCostUsd) &&
    value.estimatedCostUsd >= 0 &&
    date(value.expiresAt) &&
    (value.uploadHeaders === undefined ||
      (object(value.uploadHeaders) &&
        Object.values(value.uploadHeaders).every(
          (entry) => typeof entry === "string",
        )))
  );
}
function downloadResponse(value: unknown): value is DownloadResponse {
  return (
    object(value) &&
    text(value.downloadUrl) &&
    text(value.wrappedKey) &&
    text(value.iv) &&
    text(value.encryptedName)
  );
}

/** Relative API routes keep access tokens on the application origin. */
export function createVaultApi(
  getToken: () => Promise<string | undefined>,
  onUnauthorized: () => void,
) {
  async function request<T>(
    path: string,
    method: string,
    body: unknown,
    validate: (value: unknown) => value is T,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted();
    const token = await getToken();
    signal?.throwIfAborted();
    if (!token) {
      onUnauthorized();
      throw new ApiError(401, "Your session ended. Sign in again.");
    }
    let response: Response;
    try {
      response = await fetch(`/api/vault/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
          : AbortSignal.timeout(30_000),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(
        0,
        "Cannot reach OmniStore. Check your connection and try again.",
      );
    }
    if (!response.ok) {
      if (response.status === 401) onUnauthorized();
      const message =
        response.status === 401
          ? "Your session ended. Sign in again."
          : response.status === 404
            ? "This service or record is not available yet."
            : response.status === 409
              ? "The record changed. Refresh and try again."
              : response.status === 502
                ? "A storage service is unavailable. Try again shortly."
                : response.status === 400
                  ? "The service rejected these settings. Check them and try again."
                  : "OmniStore could not complete this request. Try again.";
      // Do not render server messages: existing endpoints can contain database details.
      throw new ApiError(response.status, message);
    }
    const data: unknown = await response.json().catch(() => null);
    if (!validate(data))
      throw new ApiError(
        0,
        "The service returned an unexpected response. Nothing was confirmed.",
      );
    return data;
  }
  return {
    getVault: (signal?: AbortSignal) =>
      request("vault", "GET", undefined, vaultRecord, signal),
    saveVault: (record: VaultRecord, signal?: AbortSignal) =>
      request("vault", "PUT", record, vaultRecord, signal),
    listFiles: (signal?: AbortSignal) =>
      request(
        "files",
        "GET",
        undefined,
        (value): value is ListFilesResponse =>
          object(value) &&
          Array.isArray(value.files) &&
          value.files.every(fileSummary) &&
          new Set(value.files.map((file) => file.id)).size ===
            value.files.length &&
          (value.costSummary === undefined || costSummary(value.costSummary)),
        signal,
      ),
    initUpload: (body: InitUploadRequest, signal?: AbortSignal) =>
      request("files/init", "POST", body, uploadResponse, signal),
    confirm: (fileId: string, signal?: AbortSignal) =>
      request(
        "files/confirm",
        "POST",
        { fileId },
        (value): value is ConfirmUploadResponse =>
          object(value) &&
          value.fileId === fileId &&
          value.status === "available",
        signal,
      ),
    download: (id: string, signal?: AbortSignal) =>
      request(
        `files/download?id=${encodeURIComponent(id)}`,
        "GET",
        undefined,
        downloadResponse,
        signal,
      ),
    deleteFile: (id: string, signal?: AbortSignal) =>
      request(
        `files?id=${encodeURIComponent(id)}`,
        "DELETE",
        undefined,
        (value): value is DeleteFileResponse =>
          object(value) && value.fileId === id && value.status === "deleting",
        signal,
      ),
  };
}
export type VaultApi = ReturnType<typeof createVaultApi>;

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
