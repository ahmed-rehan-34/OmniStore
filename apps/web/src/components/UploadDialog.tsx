import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  CloudUpload,
  FileUp,
  Info,
  ShieldCheck,
  X,
} from "lucide-react";
import type { InitUploadResponse } from "shared";
import { errorMessage, type VaultApi } from "../lib/api";
import { uploadFile, type UploadPhase } from "../lib/transfers";
import { formatBytes, MAX_FILE_BYTES } from "../lib/files";
import { Modal } from "./Modal";

interface UploadDialogProps {
  onClose: () => void;
  api: VaultApi;
  vaultKey: CryptoKey;
  onComplete: (result: InitUploadResponse, name: string) => void;
}

export function UploadDialog({
  onClose,
  onComplete,
  api,
  vaultKey,
}: UploadDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [retentionDays, setRetentionDays] = useState("90");
  const [expectedReads, setExpectedReads] = useState("1");
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<UploadPhase | null>(null);
  const operation = useRef<AbortController | null>(null);
  const busy = phase !== null;
  useEffect(() => () => operation.current?.abort(), []);
  function close() {
    operation.current?.abort();
    onClose();
  }

  function chooseFile(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    if (files.length > 1) {
      setError("Choose one file at a time.");
      return;
    }
    const candidate = files[0];
    if (candidate.size === 0 || candidate.size > MAX_FILE_BYTES) {
      setFile(null);
      setError(
        candidate.size === 0
          ? "Choose a file that is not empty."
          : "The encrypted file must fit within 100 MiB. Leave 16 bytes for its authentication tag.",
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setError("");
    try {
      const result = await uploadFile(
        api,
        vaultKey,
        file,
        Number(retentionDays),
        Number(expectedReads),
        controller.signal,
        setPhase,
      );
      if (!controller.signal.aborted) onComplete(result, file.name);
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          errorMessage(failure) +
            " An incomplete upload may remain in your file list; delete it before retrying.",
        );
    } finally {
      if (!controller.signal.aborted) {
        setPhase(null);
        operation.current = null;
      }
    }
  }

  return (
    <Modal title="Add a file" titleId="upload-heading" onClose={close}>
      <p className="modal-description">
        Choose a file and set how long to keep it.
      </p>
      <form onSubmit={handleSubmit}>
        <fieldset className="upload-fields" disabled={busy}>
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a file"
            onChange={(event) => {
              chooseFile(event.target.files);
              event.target.value = "";
            }}
          />
          {file ? (
            <div className="chosen-file">
              <span className="chosen-file-icon">
                <FileUp size={25} />
              </span>
              <span>
                <strong>{file.name}</strong>
                <small>{formatBytes(file.size)} · Ready to encrypt</small>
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
              <small>Any file type · 100 MiB encrypted size limit</small>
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
              Expected downloads (total)
              <input
                type="number"
                min="0"
                max="1000000"
                step="1"
                required
                aria-label="Expected downloads (total)"
                value={expectedReads}
                onChange={(event) => setExpectedReads(event.target.value)}
              />
            </label>
          </div>
          <div className="placement-preview">
            <span className="provider-monogram b2">
              <ShieldCheck size={22} />
            </span>
            <div>
              <strong>Let OmniStore find a home for it</strong>
              <span>
                Storage is chosen from encrypted size, retention and downloads.
              </span>
            </div>
          </div>
          <p className="preview-note">
            <Info size={16} />
            <span>
              Your file and filename are encrypted on this device before upload.
              Cancelling a transfer may leave an incomplete file record.
            </span>
          </p>
        </fieldset>
        {phase && (
          <p className="upload-progress" role="status">
            {phase}...
          </p>
        )}
        <div className="modal-footer">
          <button
            className="button button-secondary"
            type="button"
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={!file || busy}
          >
            {busy ? "Working..." : "Encrypt & upload"}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
