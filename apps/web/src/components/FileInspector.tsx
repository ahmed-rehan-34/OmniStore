import { ArrowDownToLine, Clock3, RotateCcw, Trash2, X } from "lucide-react";
import { FileTypeIcon } from "./FileTable";
import {
  DAY_MS,
  formatBytes,
  formatDate,
  PROVIDERS,
  type PreviewFile,
} from "../mock-data";

interface FileInspectorProps {
  file: PreviewFile;
  onClose: () => void;
  onTrash: (file: PreviewFile) => void;
  onRestore: (id: string) => void;
  onRemove: (file: PreviewFile) => void;
  onDownload: (file: PreviewFile) => void;
}

export function FileInspector({
  file,
  onClose,
  onTrash,
  onRestore,
  onRemove,
  onDownload,
}: FileInspectorProps) {
  const daysLeft = Math.max(
    0,
    Math.ceil((file.expiresAt - Date.now()) / DAY_MS),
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
        <span>Sample file</span>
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
          <dd>{file.trashed ? "In trash" : "Sample metadata"}</dd>
        </div>
      </dl>
      <div className={"retention-detail " + (daysLeft <= 7 ? "due" : "")}>
        <Clock3 size={17} />
        <span>{daysLeft} days left in retention</span>
      </div>
      <div className="inspector-actions">
        {file.trashed ? (
          <>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => onRestore(file.id)}
            >
              <RotateCcw size={17} />
              Restore
            </button>
            <button
              className="text-action danger"
              type="button"
              onClick={() => onRemove(file)}
            >
              <Trash2 size={16} />
              Remove from preview
            </button>
          </>
        ) : (
          <>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => onDownload(file)}
            >
              <ArrowDownToLine size={17} />
              Download sample note
            </button>
            <button
              className="text-action"
              type="button"
              onClick={() => onTrash(file)}
            >
              <Trash2 size={16} />
              Move to trash
            </button>
          </>
        )}
      </div>
      <p className="inspector-footnote">
        The original file is not stored in this preview.
      </p>
    </aside>
  );
}
