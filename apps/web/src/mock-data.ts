export type Provider = "b2" | "r2" | "minio";
export type FileKind = "document" | "image" | "archive";
export type VaultView = "files" | "expiring" | "trash";

export interface PreviewFile {
  id: string;
  name: string;
  sizeBytes: number;
  provider: Provider;
  kind: FileKind;
  addedAt: number;
  expiresAt: number;
  trashed: boolean;
}

export const MAX_FILE_BYTES = 104_857_600;
export const DAY_MS = 86_400_000;

export const PROVIDERS: Record<
  Provider,
  { name: string; shortName: string; description: string }
> = {
  b2: {
    name: "Backblaze B2",
    shortName: "B2",
    description: "Public object storage",
  },
  r2: {
    name: "Cloudflare R2",
    shortName: "R2",
    description: "Public object storage",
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

// Relative dates keep the preview meaningful whenever it is opened.
export function createSampleFiles(): PreviewFile[] {
  const now = Date.now();
  const samples: Array<[string, number, Provider, number, number]> = [
    ["Project proposal.pdf", 2_400_000, "b2", 1, 88],
    ["Brand guidelines.pdf", 4_800_000, "r2", 1, 179],
    ["December invoices.xlsx", 840_000, "b2", 2, 5],
    ["Workspace moodboard.png", 6_200_000, "r2", 3, 27],
    ["Client agreement.pdf", 1_200_000, "b2", 4, 3],
    ["Website assets.zip", 18_600_000, "minio", 5, 55],
    ["Research notes.docx", 360_000, "b2", 6, 84],
    ["Team photo.jpg", 3_400_000, "r2", 7, 173],
  ];
  return samples.map(
    ([name, sizeBytes, provider, ageDays, remainingDays], index) => ({
      id: `sample-${index + 1}`,
      name,
      sizeBytes,
      provider,
      kind: getFileKind(name),
      addedAt: now - ageDays * DAY_MS,
      expiresAt: now + remainingDays * DAY_MS,
      trashed: false,
    }),
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(0)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(timestamp);
}
