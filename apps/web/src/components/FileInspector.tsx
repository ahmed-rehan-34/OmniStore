import { ArrowDownToLine, Clock3, Trash2, X } from "lucide-react";
import { FileTypeIcon } from "./FileTable";
import {
  DAY_MS,
  canDownload,
  canDelete,
  STATUS_LABELS,
  formatBytes,
  formatDate,
  PROVIDERS,
  type VaultFile,
} from "../lib/files";

interface FileInspectorProps {
  file: VaultFile;
  onClose: () => void;
  busy: boolean;
  now: number;
  onDelete: (file: VaultFile) => void;
  onDownload: (file: VaultFile) => void;
}

export function FileInspector({
  file,
  onClose,
  busy,
  now,
  onDelete,
  onDownload,
}: FileInspectorProps) {
  const daysLeft = Math.max(
    0,
    Math.ceil((Date.parse(file.expiresAt) - now) / DAY_MS),
  );
  return (
    <aside className="file-inspector" aria-label="Selected file details">
      <div className="inspector-heading">
        <h2>File details</h2>
        <button
          className="icon-button"
          type="button"
          aria-label="Close file details"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <div className={"file-cover " + file.kind}>
        <FileTypeIcon file={file} />
        <span>Encrypted file</span>
      </div>
      <h3>{file.name}</h3>
      <p className="inspector-subtitle">
        {formatBytes(file.sizeBytes)} &middot;{" "}
        {file.name.split(".").pop()?.toUpperCase()} file
      </p>
      <dl className="inspector-metadata">
        <div>
          <dt>Storage location</dt>
          <dd>{PROVIDERS[file.provider].name}</dd>
        </div>
        <div>
          <dt>Added</dt>
          <dd>{formatDate(file.addedAt)}</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>{formatDate(file.expiresAt)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{STATUS_LABELS[file.status]}</dd>
        </div>
      </dl>
      <div className={"retention-detail " + (daysLeft <= 7 ? "due" : "")}>
        <Clock3 size={17} />
        <span>{daysLeft} days left in retention</span>
      </div>
      <div className="inspector-actions">
        <button
          className="button button-secondary"
          type="button"
          disabled={busy || !canDownload(file, now) || file.nameUnreadable}
          onClick={() => onDownload(file)}
        >
          <ArrowDownToLine size={17} />
          {busy ? "Working..." : "Download"}
        </button>
        <button
          className="text-action"
          type="button"
          disabled={busy || !canDelete(file)}
          onClick={() => onDelete(file)}
        >
          <Trash2 size={16} />
          Delete file
        </button>
      </div>
      <p className="inspector-footnote">
        Downloads are decrypted on your device. Deletion is permanent.
      </p>
    </aside>
  );
}
