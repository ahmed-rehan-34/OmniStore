import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { ArrowRight, Check, CloudUpload, FileUp, Info, X } from "lucide-react";
import {
  DAY_MS,
  formatBytes,
  getFileKind,
  MAX_FILE_BYTES,
  type PreviewFile,
} from "../mock-data";
import { Modal } from "./Modal";

interface UploadDialogProps {
  onClose: () => void;
  onAdd: (file: PreviewFile) => void;
}

export function UploadDialog({ onClose, onAdd }: UploadDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [retentionDays, setRetentionDays] = useState("90");
  const [expectedReads, setExpectedReads] = useState("1");
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");

  function chooseFile(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    if (files.length > 1) {
      setError("Choose one file at a time for this preview.");
      return;
    }
    const candidate = files[0];
    if (candidate.size === 0 || candidate.size > MAX_FILE_BYTES) {
      setFile(null);
      setError(
        candidate.size === 0
          ? "Choose a file that is not empty."
          : "This file exceeds the 100 MiB size limit.",
      );
      return;
    }
    setFile(candidate);
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setIsDragging(false);
    chooseFile(event.dataTransfer.files);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const now = Date.now();
    onAdd({
      id: crypto.randomUUID(),
      name: file.name,
      sizeBytes: file.size,
      kind: getFileKind(file.name),
      provider: expectedReads === "8" ? "r2" : "b2",
      addedAt: now,
      expiresAt: now + Number(retentionDays) * DAY_MS,
      trashed: false,
    });
  }

  return (
    <Modal title="Add a file" titleId="upload-heading" onClose={onClose}>
      <p className="modal-description">
        A first look at your upload flow. Nothing leaves your device.
      </p>
      <form onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a file"
          onChange={(event) => chooseFile(event.target.files)}
        />
        {file ? (
          <div className="chosen-file">
            <span className="chosen-file-icon">
              <FileUp size={25} />
            </span>
            <span>
              <strong>{file.name}</strong>
              <small>{formatBytes(file.size)} · Ready for preview</small>
            </span>
            <button
              className="icon-button"
              type="button"
              aria-label="Remove selected file"
              onClick={() => {
                setFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
            >
              <X size={18} />
            </button>
          </div>
        ) : (
          <button
            className={`drop-zone ${isDragging ? "dragging" : ""}`}
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <span className="drop-icon">
              <CloudUpload size={29} strokeWidth={1.5} />
            </span>
            <strong>
              Drop your file here, or <span>browse</span>
            </strong>
            <small>Any file type · Up to 100 MiB per file</small>
          </button>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-row">
          <label>
            Keep this file for
            <select
              aria-label="Keep this file for"
              value={retentionDays}
              onChange={(event) => setRetentionDays(event.target.value)}
            >
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="180">180 days</option>
              <option value="365">1 year</option>
            </select>
          </label>
          <label>
            How often will you open it?
            <select
              aria-label="How often will you open it?"
              value={expectedReads}
              onChange={(event) => setExpectedReads(event.target.value)}
            >
              <option value="0">Rarely</option>
              <option value="1">About once a month</option>
              <option value="8">Several times a month</option>
            </select>
          </label>
        </div>
        <div className="placement-preview">
          <span
            className={`provider-monogram ${expectedReads === "8" ? "r2" : "b2"}`}
          >
            {expectedReads === "8" ? "R2" : "B2"}
          </span>
          <div>
            <strong>
              {expectedReads === "8" ? "Cloudflare R2" : "Backblaze B2"}
            </strong>
            <span>Illustrative placement · not a live cost calculation</span>
          </div>
          <Check size={17} />
        </div>
        <p className="preview-note">
          <Info size={16} />
          <span>
            UI preview only. We use the filename and size; file contents are not
            read, encrypted or uploaded. Changes reset on refresh.
          </span>
        </p>
        <div className="modal-footer">
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={!file}
          >
            Add to preview
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
