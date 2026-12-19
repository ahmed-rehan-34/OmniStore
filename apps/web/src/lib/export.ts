import type { FileSummary } from "shared";
import { MAX_FILE_SIZE_BYTES } from "shared";
import type { VaultApi } from "./api";
import { canDownload } from "./files";
import { downloadFile } from "./transfers";

export const MAX_EXPORT_BYTES = MAX_FILE_SIZE_BYTES;
export const MAX_EXPORT_FILES = 1000;
export interface ExportProgress {
  completed: number;
  total: number;
  name: string;
}

export function validateExport(files: FileSummary[]): void {
  if (!files.length)
    throw new Error("Choose at least one available file to export.");
  if (
    files.length > MAX_EXPORT_FILES ||
    new Set(files.map((file) => file.id)).size !== files.length
  ) {
    throw new Error("Choose up to 1,000 different files for one export.");
  }
  if (
    files.some(
      (file) =>
        !canDownload(file) ||
        !Number.isSafeInteger(file.sizeBytes) ||
        file.sizeBytes < 17,
    )
  ) {
    throw new Error(
      "Only available, unexpired files can be exported. Refresh your file list.",
    );
  }
  if (
    files.reduce((total, file) => total + file.sizeBytes, 0) > MAX_EXPORT_BYTES
  ) {
    throw new Error(
      "Choose a smaller batch. One export supports up to 100 MiB of stored data.",
    );
  }
}

/** Flat, portable archive names; collisions never overwrite another original. */
export function exportFilename(original: string, used: Set<string>): string {
  let safe = original
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f-\x9f<>:"/\\|?*]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim();
  safe =
    Array.from(safe)
      .slice(0, 180)
      .join("")
      .replace(/[. ]+$/g, "") || "file";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe))
    safe = "_" + safe;
  const dot = safe.lastIndexOf(".");
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const extension = dot > 0 ? safe.slice(dot) : "";
  let candidate = safe;
  for (let index = 2; used.has(candidate.toLowerCase()); index++)
    candidate = `${stem} (${index})${extension}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function exportFiles(
  api: VaultApi,
  vaultKey: CryptoKey,
  files: FileSummary[],
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void,
): Promise<Blob> {
  validateExport(files);
  signal.throwIfAborted();
  const { Zip, ZipPassThrough } = await import("fflate");
  signal.throwIfAborted();
  const chunks: Blob[] = [];
  const used = new Set<string>();
  let zipError: Error | null = null;
  let finished = false;
  const zip = new Zip((error, data, final) => {
    if (error) {
      zipError = error;
      return;
    }
    // Blob parts release per-file ArrayBuffers after each entry is processed.
    chunks.push(new Blob([new Uint8Array(data)]));
    finished = final;
  });
  const terminate = () => zip.terminate();
  signal.addEventListener("abort", terminate, { once: true });
  try {
    for (const [index, file] of files.entries()) {
      signal.throwIfAborted();
      onProgress({
        completed: index,
        total: files.length,
        name: "Downloading and verifying file",
      });
      const decrypted = await downloadFile(api, vaultKey, file, signal);
      signal.throwIfAborted();
      const entry = new ZipPassThrough(exportFilename(decrypted.name, used));
      zip.add(entry);
      entry.push(new Uint8Array(decrypted.bytes), true);
      if (zipError) throw zipError;
      onProgress({
        completed: index + 1,
        total: files.length,
        name: decrypted.name,
      });
      // Yield between files so cancel and lock remain responsive.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    zip.end();
    if (zipError) throw zipError;
    if (!finished)
      throw new Error("Could not finish the archive. No export was saved.");
    return new Blob(chunks, { type: "application/zip" });
  } catch (error) {
    zip.terminate();
    chunks.length = 0;
    throw error;
  } finally {
    signal.removeEventListener("abort", terminate);
  }
}
