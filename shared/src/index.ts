// ---------- Common ----------
export type Provider = "minio" | "b2" | "r2";

export type FileStatus =
  | "pending"        // metadata created, upload not confirmed
  | "available"      // upload confirmed, downloadable
  | "expired"        // past expires_at, awaiting deletion
  | "deleting"
  | "delete_failed"; // lifecycle will retry

export interface ApiError {
  error: string;     // short machine code, e.g. "unauthorized", "not_found"
  message: string;   // human-readable
}

export const MAX_FILE_SIZE_BYTES = 104_857_600; // 100 MB

// ---------- Vault service ----------
// All endpoints require: Authorization: Bearer <Supabase access token>

// POST /api/vault/files/init
export interface InitUploadRequest {
  encryptedName: string;   // filename encrypted in the browser
  sizeBytes: number;       // size of the ENCRYPTED payload
  retentionDays: number;
  expectedReads: number;
  wrappedKey: string;      // file key wrapped by the vault key
  iv: string;
}
export interface InitUploadResponse {
  fileId: string;
  provider: Provider;
  estimatedCostUsd: number;
  uploadUrl: string;       // presigned PUT URL
  uploadHeaders?: Record<string, string>;
  expiresAt: string;       // ISO date
}

// POST /api/vault/files/confirm   body: { fileId }
export interface ConfirmUploadRequest { fileId: string; }
export interface ConfirmUploadResponse { fileId: string; status: "available"; }

// GET /api/vault/files
export interface FileSummary {
  id: string;
  encryptedName: string;
  sizeBytes: number;
  provider: Provider;
  status: FileStatus;
  expiresAt: string;
  createdAt: string;
}
// Modelled lifetime storage cost of the user's files at list prices, in USD.
export interface CostSummary {
  fileCount: number;
  omnistoreUsd: number;    // each file at its cheapest eligible provider
  allB2Usd: number;
  allR2Usd: number;
  allS3Usd: number;        // comparison baseline
  pricesDated: string;
}
export interface ListFilesResponse { files: FileSummary[]; costSummary?: CostSummary; }

// GET /api/vault/files/download?id=<fileId>
export interface DownloadResponse {
  downloadUrl: string;     // presigned GET URL
  wrappedKey: string;
  iv: string;
  encryptedName: string;
}

// DELETE /api/vault/files?id=<fileId>
export interface DeleteFileResponse { fileId: string; status: "deleting"; }

// Vault keys (set up once per user)
// PUT /api/vault/vault, GET /api/vault/vault
export interface VaultRecord {
  kdfSalt: string;
  wrappedVaultKey: string;
}

// ---------- Placement service ----------
// POST /api/placement/recommend  (service-to-service, called by Vault)
export interface PlacementRequest {
  sizeBytes: number;
  retentionDays: number;
  expectedReads: number;
}
export interface ProviderEstimate {
  provider: Provider;
  estimatedCostUsd: number;
  eligible: boolean;
  reason?: string;         // why ineligible
}
export interface PlacementResponse {
  provider: Provider;
  estimatedCostUsd: number;
  allS3CostUsd: number;    // comparison baseline
  pricesDated: string;     // date of price data
  candidates: ProviderEstimate[];
}

// ---------- Lifecycle service ----------
// POST /api/lifecycle/run  (cron-triggered)
export interface LifecycleRunResponse {
  scanned: number;
  deleted: number;
  failed: number;
}