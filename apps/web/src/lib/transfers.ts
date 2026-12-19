import {
  MAX_FILE_SIZE_BYTES,
  type FileSummary,
  type InitUploadResponse,
} from "shared";
import type { VaultApi } from "./api";
import { decryptFile, decryptName, encryptFile } from "./crypto";
import { canDownload } from "./files";

export type UploadPhase =
  | "Encrypting in your browser"
  | "Choosing storage"
  | "Uploading encrypted file"
  | "Confirming upload";

export function storageUrl(value: string): string {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
  ) {
    throw new Error("The storage service returned an unsafe transfer URL.");
  }
  if (url.pathname.startsWith("/stub/")) {
    throw new Error(
      "File storage is not connected yet. Your file was not uploaded.",
    );
  }
  return url.href;
}

async function storageFetch(
  url: string,
  options: RequestInit,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  try {
    const response = await fetch(storageUrl(url), {
      ...options,
      signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Transfer rejected.");
    return response;
  } catch (error) {
    if (signal.aborted) throw error;
    if (
      error instanceof Error &&
      /unsafe transfer|not connected yet/.test(error.message)
    )
      throw error;
    throw new Error(
      "The storage transfer failed. Check your connection, or try again if the link expired.",
    );
  }
}

export async function uploadFile(
  api: VaultApi,
  vaultKey: CryptoKey,
  file: File,
  retentionDays: number,
  expectedReads: number,
  signal: AbortSignal,
  onPhase: (phase: UploadPhase) => void,
): Promise<InitUploadResponse> {
  if (
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > 3650 ||
    !Number.isInteger(expectedReads) ||
    expectedReads < 0 ||
    expectedReads > 1_000_000
  ) {
    throw new Error("Check the retention period and expected downloads.");
  }
  signal.throwIfAborted();
  onPhase("Encrypting in your browser");
  const encrypted = await encryptFile(file, vaultKey);
  signal.throwIfAborted();
  onPhase("Choosing storage");
  const result = await api.initUpload(
    {
      encryptedName: encrypted.encryptedName,
      sizeBytes: encrypted.bytes.byteLength,
      retentionDays,
      expectedReads,
      wrappedKey: encrypted.wrappedKey,
      iv: encrypted.iv,
    },
    signal,
  );
  signal.throwIfAborted();
  onPhase("Uploading encrypted file");
  const headers = new Headers(result.uploadHeaders);
  if (headers.has("authorization") || headers.has("cookie")) {
    throw new Error(
      "The storage service returned unsupported transfer headers.",
    );
  }
  if (!headers.has("content-type"))
    headers.set("content-type", "application/octet-stream");
  await storageFetch(
    result.uploadUrl,
    { method: "PUT", headers, body: encrypted.bytes },
    signal,
  );
  signal.throwIfAborted();
  onPhase("Confirming upload");
  await api.confirm(result.fileId, signal);
  signal.throwIfAborted();
  return result;
}

async function readEncryptedBody(
  response: Response,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  if (
    Number(response.headers.get("content-length")) > MAX_FILE_SIZE_BYTES ||
    !response.body
  ) {
    throw new Error(
      "The encrypted file exceeds the supported size or is missing.",
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_FILE_SIZE_BYTES)
        throw new Error("The encrypted file exceeds the supported size.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

export async function downloadFile(
  api: VaultApi,
  vaultKey: CryptoKey,
  file: FileSummary,
  signal: AbortSignal,
): Promise<{ bytes: ArrayBuffer; name: string }> {
  if (!canDownload(file))
    throw new Error("Only available, unexpired files can be downloaded.");
  const metadata = await api.download(file.id, signal);
  signal.throwIfAborted();
  if (metadata.encryptedName !== file.encryptedName)
    throw new Error("The file changed. Refresh before downloading.");
  const response = await storageFetch(
    metadata.downloadUrl,
    { method: "GET" },
    signal,
  );
  const encrypted = await readEncryptedBody(response, signal);
  signal.throwIfAborted();
  if (encrypted.byteLength !== file.sizeBytes)
    throw new Error(
      "This encrypted file is incomplete or has changed. Download cancelled.",
    );
  try {
    const [bytes, name] = await Promise.all([
      decryptFile(encrypted, metadata.wrappedKey, metadata.iv, vaultKey),
      decryptName(metadata.encryptedName, vaultKey),
    ]);
    signal.throwIfAborted();
    return { bytes, name };
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(
      "This file could not be authenticated or decrypted. No plaintext was downloaded.",
    );
  }
}

export function saveDownload(bytes: ArrayBuffer, name: string) {
  saveBlob(new Blob([bytes], { type: "application/octet-stream" }), name);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    name.replace(/[\x00-\x1f\x7f/\\]/g, "_").replace(/^\.+$/, "file") ||
    "download";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
