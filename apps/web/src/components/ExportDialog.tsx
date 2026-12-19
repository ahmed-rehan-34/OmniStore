import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, ArrowDownToLine, Info } from "lucide-react";
import type { VaultApi } from "../lib/api";
import { errorMessage } from "../lib/api";
import { canDownload, formatBytes, type VaultFile } from "../lib/files";
import {
  exportFiles,
  validateExport,
  type ExportProgress,
} from "../lib/export";
import { saveBlob } from "../lib/transfers";
import { Modal } from "./Modal";

export function ExportDialog({
  api,
  vaultKey,
  files,
  selectedIds,
  onClose,
  onComplete,
}: {
  api: VaultApi;
  vaultKey: CryptoKey;
  files: VaultFile[];
  selectedIds: Set<string>;
  onClose: () => void;
  onComplete: (count: number) => void;
}) {
  const available = files.filter(
    (file) => canDownload(file) && !file.nameUnreadable,
  );
  const selected = available.filter((file) => selectedIds.has(file.id));
  const [scope, setScope] = useState<"selected" | "all">(
    selected.length ? "selected" : "all",
  );
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  const candidates = scope === "selected" ? selected : available;
  let validation = "";
  try {
    validateExport(candidates);
  } catch (failure) {
    validation = errorMessage(failure);
  }
  const excluded =
    scope === "selected"
      ? files.filter((file) => selectedIds.has(file.id)).length -
        selected.length
      : files.length - available.length;
  function close() {
    operation.current?.abort();
    onClose();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current || !acknowledged || validation) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    try {
      const archive = await exportFiles(
        api,
        vaultKey,
        candidates,
        controller.signal,
        setProgress,
      );
      controller.signal.throwIfAborted();
      saveBlob(
        archive,
        `omnistore-export-${new Date().toISOString().slice(0, 10)}.zip`,
      );
      onComplete(candidates.length);
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          errorMessage(failure) +
            " No archive was saved. You can retry the export.",
        );
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        operation.current = null;
      }
    }
  }
  return (
    <Modal title="Export your files" titleId="export-heading" onClose={close}>
      <p className="modal-description">
        Download verified originals together in one ZIP. Files stay in your
        vault.
      </p>
      <form className="export-form" onSubmit={submit}>
        <fieldset className="export-options" disabled={busy}>
          <label>
            <input
              type="radio"
              name="export-scope"
              value="selected"
              checked={scope === "selected"}
              disabled={!selected.length}
              onChange={() => setScope("selected")}
            />
            <span>
              Selected available files<strong>{selected.length}</strong>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="export-scope"
              value="all"
              checked={scope === "all"}
              onChange={() => setScope("all")}
            />
            <span>
              All available files in this list
              <strong>{available.length}</strong>
            </span>
          </label>
        </fieldset>
        <div className="export-summary">
          <Archive size={22} />
          <span>
            <strong>
              {candidates.length} {candidates.length === 1 ? "file" : "files"}
            </strong>
            <small>
              {formatBytes(
                candidates.reduce((total, file) => total + file.sizeBytes, 0),
              )}{" "}
              stored data &middot; 100 MiB per export
            </small>
          </span>
        </div>
        {excluded > 0 && (
          <p className="export-note">
            {excluded} pending, expired or unreadable{" "}
            {excluded === 1 ? "file is" : "files are"} excluded.
          </p>
        )}
        <p className="export-warning">
          <Info size={17} />
          <span>
            The ZIP is <strong>not encrypted</strong>. Anyone with the archive
            can read its files. Store it somewhere safe.
          </span>
        </p>
        <label className="export-consent">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={busy}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>
            I understand that the exported ZIP contains unencrypted files.
          </span>
        </label>
        {(error || validation) && (
          <p className="form-error" role="alert">
            {error || validation}
          </p>
        )}
        {busy && (
          <div className="export-progress" role="status">
            <progress
              max={progress?.total || candidates.length || 1}
              value={progress?.completed || 0}
            />
            <span>
              {progress
                ? `${progress.completed} of ${progress.total} files verified`
                : "Preparing your export..."}
            </span>
          </div>
        )}
        <div className="modal-footer">
          <button
            className="button button-secondary"
            type="button"
            onClick={close}
          >
            {busy ? "Cancel export" : "Cancel"}
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={busy || !acknowledged || !!validation}
          >
            <ArrowDownToLine size={16} />
            {busy ? "Exporting..." : "Download ZIP"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
