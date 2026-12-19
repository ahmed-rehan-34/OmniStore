import { MAX_FILE_SIZE_BYTES, type FileStatus, type FileSummary } from "shared";
export type { Provider } from "shared";

export type FileKind = "document" | "image" | "archive";
export type VaultView = "files" | "expiring" | "cleanup";

export interface VaultFile extends FileSummary {
  name: string;
  kind: FileKind;
  addedAt: number;
  nameUnreadable: boolean;
}

// Web Crypto appends a 128-bit authentication tag to the encrypted payload.
export const MAX_FILE_BYTES = MAX_FILE_SIZE_BYTES - 16;
export const DAY_MS = 86_400_000;
export const STATUS_LABELS: Record<FileStatus, string> = {
  pending: "Upload incomplete",
  available: "Available",
  expired: "Expired",
  deleting: "Deletion requested",
  delete_failed: "Cleanup needs attention",
};
export const PROVIDERS = {
  b2: {
    name: "Backblaze B2",
    shortName: "B2",
    description: "Cloud object storage",
  },
  r2: {
    name: "Cloudflare R2",
    shortName: "R2",
    description: "Cloud object storage",
  },
  minio: {
    name: "MinIO",
    shortName: "M",
    description: "Local development storage",
  },
};

export function getFileKind(name: string): FileKind {
  if (/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(name)) return "image";
  if (/\.(zip|rar|7z|tar|gz)$/i.test(name)) return "archive";
  return "document";
}

export function isCleanup(file: FileSummary, now = Date.now()): boolean {
  return (
    ["expired", "deleting", "delete_failed"].includes(file.status) ||
    Date.parse(file.expiresAt) <= now
  );
}

export function isExpiring(file: FileSummary, now = Date.now()): boolean {
  const remaining = Date.parse(file.expiresAt) - now;
  return (
    file.status === "available" && remaining > 0 && remaining <= 7 * DAY_MS
  );
}

export function canDownload(file: FileSummary, now = Date.now()): boolean {
  return file.status === "available" && !isCleanup(file, now);
}

export function canDelete(file: FileSummary): boolean {
  return (
    file.status === "available" ||
    file.status === "expired" ||
    file.status === "delete_failed"
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(0)} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}

export function formatDate(timestamp: number | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp));
}
