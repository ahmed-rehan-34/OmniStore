import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  History,
  Info,
  LayoutGrid,
  List,
  LogOut,
  PanelRight,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { FileTable, FileTypeIcon } from "./components/FileTable";
import { FileGrid } from "./components/FileGrid";
import { FileInspector } from "./components/FileInspector";
import { CostComparison } from "./components/CostComparison";
import { Modal } from "./components/Modal";
import { StorageMap } from "./components/StorageMap";
import { VaultHeader } from "./components/VaultHeader";
import { UploadDialog } from "./components/UploadDialog";
import { ExportDialog } from "./components/ExportDialog";
import { useViewNavigation } from "./hooks/useViewNavigation";
import { useVaultFiles } from "./hooks/useVaultFiles";
import { errorMessage, type VaultApi } from "./lib/api";
import { downloadFile, saveDownload } from "./lib/transfers";
import {
  canDownload,
  canDelete,
  formatBytes,
  formatDate,
  isCleanup,
  isExpiring,
  PROVIDERS,
  STATUS_LABELS,
  type FileKind,
  type VaultFile,
  type Provider,
  type VaultView,
} from "./lib/files";

type Overlay = "upload" | "export" | "providers" | "about" | "activity" | null;
type Category = "all" | FileKind;
const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: "all", label: "All files" },
  { id: "document", label: "Documents" },
  { id: "image", label: "Images" },
  { id: "archive", label: "Archives" },
];

export function VaultWorkspace({
  api,
  vaultKey,
  userLabel,
  onLock,
  onSignOut,
}: {
  api: VaultApi;
  vaultKey: CryptoKey;
  userLabel: string;
  onLock: () => void;
  onSignOut: () => void;
}) {
  const { contentRef, transitionTo, cancelTransition } = useViewNavigation();
  const { files, costSummary, removeDeleted, loading, error, reload } =
    useVaultFiles(api, vaultKey);
  const [view, setView] = useState<VaultView>("files");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [providerFilter, setProviderFilter] = useState<Provider | "all">("all");
  const [sortDirection, setSortDirection] = useState<"newest" | "oldest">(
    "newest",
  );
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [showInspector, setShowInspector] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [deletingFiles, setDeletingFiles] = useState<VaultFile[]>([]);
  const [toast, setToast] = useState("");
  const [operationError, setOperationError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [activity, setActivity] = useState<string[]>([
    "Vault unlocked on this device.",
  ]);
  const operations = useRef<AbortController | null>(null);
  const operationBusy = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    operations.current = controller;
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      controller.abort();
      clearInterval(clock);
    };
  }, []);

  const viewFiles = files.filter((file) =>
    view === "cleanup"
      ? isCleanup(file, now)
      : view === "expiring"
        ? isExpiring(file, now)
        : !isCleanup(file, now),
  );
  const visibleFiles = viewFiles
    .filter(
      (file) =>
        file.name.toLowerCase().includes(query.trim().toLowerCase()) &&
        (category === "all" || file.kind === category) &&
        (providerFilter === "all" || file.provider === providerFilter),
    )
    .sort((a, b) =>
      sortDirection === "newest"
        ? b.addedAt - a.addedAt
        : a.addedAt - b.addedAt,
    );
  const selectedFiles = visibleFiles.filter((file) => selectedIds.has(file.id));
  const selectedFile = files.find((file) => file.id === selectedFileId) ?? null;
  const inspectedFile = selectedFiles.length === 1 ? selectedFiles[0] : null;
  const viewTitle =
    view === "cleanup"
      ? "Cleanup"
      : view === "expiring"
        ? "Expiring soon"
        : "My files";

  function clearSelection() {
    setSelectedIds(new Set());
    setShowInspector(false);
  }
  function clearFilters() {
    setQuery("");
    setCategory("all");
    setProviderFilter("all");
    clearSelection();
  }
  function navigate(next: VaultView) {
    setView(next);
    clearFilters();
  }
  function navigateFromHeader(next: VaultView) {
    if (next === view) {
      cancelTransition();
      return;
    }
    transitionTo(() => navigate(next));
  }
  function selectFile(file: VaultFile) {
    setSelectedIds(new Set([file.id]));
  }
  function setSelectedFile(file: VaultFile | null) {
    setSelectedFileId(file?.id ?? null);
  }
  function toggleSelection(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelectedIds(
      selectedFiles.length === visibleFiles.length
        ? new Set()
        : new Set(visibleFiles.map((file) => file.id)),
    );
  }
  function toggleInspector() {
    if (!inspectedFile) return;
    if (window.matchMedia("(max-width: 1100px)").matches)
      setSelectedFile(inspectedFile);
    else setShowInspector((current) => !current);
  }
  function notify(message: string) {
    setToast(message);
    setActivity((current) => [message, ...current].slice(0, 30));
  }
  async function download(file: VaultFile) {
    const signal = operations.current?.signal;
    if (
      !signal ||
      signal.aborted ||
      operationBusy.current ||
      file.nameUnreadable
    )
      return;
    operationBusy.current = true;
    setBusy(true);
    setOperationError("");
    try {
      const result = await downloadFile(api, vaultKey, file, signal);
      signal.throwIfAborted();
      saveDownload(result.bytes, result.name);
      notify(`${result.name} decrypted and downloaded.`);
    } catch (failure) {
      if (!signal.aborted) setOperationError(errorMessage(failure));
    } finally {
      operationBusy.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  async function confirmDeletion() {
    const signal = operations.current?.signal;
    if (!signal || signal.aborted || operationBusy.current) return;
    operationBusy.current = true;
    setBusy(true);
    setOperationError("");
    let completed = 0;
    try {
      for (const file of deletingFiles) {
        if (!canDelete(file)) continue;
        await api.deleteFile(file.id, signal);
        signal.throwIfAborted();
        completed++;
        removeDeleted(file.id);
        notify(`${file.name} permanently deleted.`);
      }
      setSelectedFile(null);
      clearSelection();
    } catch (failure) {
      if (!signal.aborted)
        setOperationError(
          `${completed ? `${completed} file(s) deleted. ` : ""}${errorMessage(failure)} Any files not deleted remain in your vault.`,
        );
    } finally {
      operationBusy.current = false;
      if (!signal.aborted) {
        setBusy(false);
        setDeletingFiles([]);
        void reload();
      }
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to files
      </a>
      <VaultHeader
        view={view}
        files={files}
        userLabel={userLabel}
        now={now}
        onNavigate={navigateFromHeader}
        onUpload={() => setOverlay("upload")}
        onLock={onLock}
        onAbout={() => setOverlay("about")}
        onProviders={() => setOverlay("providers")}
      />
      <div className="workspace">
        <main
          ref={contentRef}
          className="main-content"
          id="main-content"
          tabIndex={-1}
        >
          <section className="page-heading" aria-label="Vault overview">
            <div>
              <p className="vault-label">
                {userLabel} <span>/</span> Personal workspace
              </p>
              <h1>{view === "files" ? "Personal vault" : viewTitle}</h1>
              <p className="vault-summary">
                {viewFiles.length} {viewFiles.length === 1 ? "file" : "files"}
                <span>&middot;</span>
                {formatBytes(
                  viewFiles.reduce((total, file) => total + file.sizeBytes, 0),
                )}
                <span>&middot;</span>
                {view === "expiring"
                  ? "Expiring within 7 days"
                  : view === "cleanup"
                    ? "Expired or awaiting deletion"
                    : "Stored across " +
                      new Set(viewFiles.map((file) => file.provider)).size +
                      " locations"}
              </p>
            </div>
            <div className="heading-tools">
              <button
                className="button button-secondary export-action"
                type="button"
                disabled={
                  busy ||
                  loading ||
                  !files.some(
                    (file) => canDownload(file, now) && !file.nameUnreadable,
                  )
                }
                onClick={() => setOverlay("export")}
              >
                <ArrowDownToLine size={15} />
                Export files
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Refresh files"
                title="Refresh files"
                disabled={loading}
                onClick={() => void reload()}
              >
                <RefreshCw size={18} />
              </button>
              <button
                className="preview-label"
                type="button"
                onClick={() => setOverlay("about")}
              >
                <span />
                Vault unlocked
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="View session activity"
                title="Session activity"
                onClick={() => setOverlay("activity")}
              >
                <History size={18} />
              </button>
            </div>
          </section>
          {viewFiles.length > 0 && (
            <StorageMap
              files={viewFiles}
              selected={providerFilter}
              onFilter={(provider) => {
                setProviderFilter(provider);
                clearSelection();
              }}
            />
          )}
          {error && (
            <div className="status-banner error-banner" role="alert">
              <Info size={18} />
              <p>{error}</p>
              <button type="button" onClick={() => void reload()}>
                Retry
              </button>
            </div>
          )}
          {operationError && (
            <div className="status-banner error-banner" role="alert">
              <Info size={18} />
              <p>{operationError}</p>
              <button type="button" onClick={() => setOperationError("")}>
                Dismiss
              </button>
            </div>
          )}
          {busy && (
            <p className="status-banner" role="status">
              Completing your file operation...
            </p>
          )}
          {files.some((file) => file.nameUnreadable) && (
            <p className="status-banner" role="status">
              Some filenames could not be decrypted. Their downloads are
              disabled; refresh or check the vault data.
            </p>
          )}
          {view === "cleanup" && (
            <p className="status-banner">
              Expired files and deletion requests appear here. Deletion is
              permanent; this vault has no restore feature.
            </p>
          )}
          <section className="files-section" aria-labelledby="files-heading">
            <h2 id="files-heading" className="sr-only">
              File browser
            </h2>
            <div className="file-toolbar">
              <div
                className="category-tabs"
                role="group"
                aria-label="Filter by file type"
              >
                {CATEGORIES.map(({ id, label }) => (
                  <button
                    key={id}
                    className={
                      category === id ? "category-tab selected" : "category-tab"
                    }
                    type="button"
                    aria-pressed={category === id}
                    onClick={() => {
                      setCategory(id);
                      clearSelection();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="file-tools">
                <label className="global-search">
                  <Search size={16} />
                  <span className="sr-only">Search files</span>
                  <input
                    type="search"
                    placeholder="Find a file..."
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      clearSelection();
                    }}
                  />
                  {query && (
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setQuery("");
                        clearSelection();
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </label>
                <label className="provider-filter">
                  <span className="sr-only">Filter by provider</span>
                  <select
                    aria-label="Filter by provider"
                    value={providerFilter}
                    onChange={(event) => {
                      setProviderFilter(event.target.value as Provider | "all");
                      clearSelection();
                    }}
                  >
                    <option value="all">All locations</option>
                    <option value="b2">Backblaze B2</option>
                    <option value="r2">Cloudflare R2</option>
                    <option value="minio">MinIO</option>
                  </select>
                  <ChevronDown size={12} />
                </label>
                <div className="view-controls">
                  <button
                    className="icon-button sort-control"
                    type="button"
                    aria-label="Sort by upload date"
                    title="Reverse upload date order"
                    onClick={() =>
                      setSortDirection((current) =>
                        current === "newest" ? "oldest" : "newest",
                      )
                    }
                  >
                    <ArrowUpDown size={17} />
                  </button>
                  <div
                    className="view-toggle"
                    role="group"
                    aria-label="File layout"
                  >
                    <button
                      type="button"
                      aria-label="List view"
                      aria-pressed={layout === "list"}
                      className={layout === "list" ? "active" : ""}
                      onClick={() => setLayout("list")}
                    >
                      <List size={18} />
                    </button>
                    <button
                      type="button"
                      aria-label="Grid view"
                      aria-pressed={layout === "grid"}
                      className={layout === "grid" ? "active" : ""}
                      onClick={() => setLayout("grid")}
                    >
                      <LayoutGrid size={16} />
                    </button>
                  </div>
                  <button
                    className={
                      showInspector ? "icon-button active" : "icon-button"
                    }
                    type="button"
                    aria-label="Toggle file details"
                    title={
                      inspectedFile
                        ? "View file details"
                        : "Select one file to view details"
                    }
                    disabled={!inspectedFile}
                    onClick={toggleInspector}
                  >
                    <PanelRight size={18} />
                  </button>
                </div>
              </div>
            </div>
            {selectedFiles.length > 0 && (
              <div className="selection-toolbar">
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Clear file selection"
                  onClick={clearSelection}
                >
                  <X size={18} />
                </button>
                <strong>{selectedFiles.length} selected</strong>
                <span className="selection-divider" />
                <button
                  type="button"
                  disabled={
                    busy ||
                    !selectedFiles.some(
                      (file) => canDownload(file, now) && !file.nameUnreadable,
                    )
                  }
                  onClick={() => setOverlay("export")}
                >
                  <ArrowDownToLine size={17} />
                  <span>Export selected</span>
                </button>
                {inspectedFile && (
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !canDownload(inspectedFile, now) ||
                      inspectedFile.nameUnreadable
                    }
                    onClick={() => void download(inspectedFile)}
                  >
                    <ArrowDownToLine size={17} />
                    <span>Download</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || !selectedFiles.some(canDelete)}
                  onClick={() =>
                    setDeletingFiles(selectedFiles.filter(canDelete))
                  }
                >
                  <Trash2 size={17} />
                  <span>Delete selected</span>
                </button>
              </div>
            )}
            <div
              className={
                showInspector && inspectedFile
                  ? "file-workbench with-inspector"
                  : "file-workbench"
              }
            >
              <div className="file-browser" aria-busy={loading}>
                {loading && (
                  <p className="list-status" role="status">
                    Refreshing your files...
                  </p>
                )}
                {loading && !files.length ? null : error && !files.length ? (
                  <p className="list-status">
                    Your file list could not be loaded. Use Retry above.
                  </p>
                ) : layout === "list" ? (
                  <FileTable
                    files={visibleFiles}
                    selectedIds={selectedIds}
                    isCleanup={view === "cleanup"}
                    now={now}
                    sortDirection={sortDirection}
                    onToggleSort={() =>
                      setSortDirection((current) =>
                        current === "newest" ? "oldest" : "newest",
                      )
                    }
                    onSelect={selectFile}
                    onToggleSelection={toggleSelection}
                    onToggleAll={toggleAll}
                    onDetails={setSelectedFile}
                    onClearFilters={clearFilters}
                  />
                ) : (
                  <FileGrid
                    files={visibleFiles}
                    selectedIds={selectedIds}
                    isCleanup={view === "cleanup"}
                    onSelect={selectFile}
                    onToggleSelection={toggleSelection}
                    onDetails={setSelectedFile}
                    onClearFilters={clearFilters}
                  />
                )}
              </div>
              {showInspector && inspectedFile && (
                <FileInspector
                  file={inspectedFile}
                  onClose={() => setShowInspector(false)}
                  busy={busy}
                  now={now}
                  onDelete={(file) => setDeletingFiles([file])}
                  onDownload={(file) => void download(file)}
                />
              )}
            </div>
            <div className="table-footer">
              <span>
                {visibleFiles.length} of {viewFiles.length} files
              </span>
              <span>
                Encrypted sizes shown. Filenames decrypted on this device.
              </span>
            </div>
          </section>
          <footer className="preview-footer">
            <span>
              <Info size={13} />
              Encrypted in your browser. Keys stay here until you lock.
            </span>
            <button type="button" onClick={() => setOverlay("about")}>
              About your vault
              <ArrowRight size={13} />
            </button>
          </footer>
        </main>
      </div>
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && (
          <div className="toast">
            <span className="toast-check">
              <Check size={16} />
            </span>
            <p>{toast}</p>
            <button
              type="button"
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setToast("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
      </div>
      {overlay === "upload" && (
        <UploadDialog
          api={api}
          vaultKey={vaultKey}
          onClose={() => setOverlay(null)}
          onComplete={(result, name) => {
            setOverlay(null);
            navigate("files");
            notify(
              `${name} uploaded to ${PROVIDERS[result.provider].name}. Estimated storage cost: $${result.estimatedCostUsd.toFixed(6)}.`,
            );
            void reload();
          }}
        />
      )}
      {overlay === "export" && (
        <ExportDialog
          api={api}
          vaultKey={vaultKey}
          files={files}
          selectedIds={selectedIds}
          onClose={() => setOverlay(null)}
          onComplete={(count) => {
            setOverlay(null);
            notify(
              `${count} ${count === 1 ? "file" : "files"} exported as an unencrypted ZIP.`,
            );
          }}
        />
      )}
      {overlay === "providers" && (
        <Modal
          title="Your storage locations"
          titleId="providers-heading"
          onClose={() => setOverlay(null)}
        >
          <p className="modal-description">
            Placement chooses a location for each new upload. Usage below comes
            from your loaded file records.
          </p>
          <div className="provider-list">
            {(Object.keys(PROVIDERS) as Provider[]).map((provider) => (
              <div className="provider-detail" key={provider}>
                <span className={`provider-tile ${provider}`}>
                  {PROVIDERS[provider].shortName}
                </span>
                <div>
                  <strong>{PROVIDERS[provider].name}</strong>
                  <span>{PROVIDERS[provider].description}</span>
                </div>
                <span className="sample-tag">
                  {formatBytes(
                    files
                      .filter((file) => file.provider === provider)
                      .reduce((sum, file) => sum + file.sizeBytes, 0),
                  )}
                </span>
              </div>
            ))}
          </div>
          {costSummary && <CostComparison summary={costSummary} />}
          <p className="preview-note">
            <Info size={16} />
            <span>
              Each file has one stored copy. A provider outage can temporarily
              prevent downloads. Usage is not a provider health check.
            </span>
          </p>
        </Modal>
      )}
      {overlay === "about" && (
        <Modal
          title="Your private vault"
          titleId="about-heading"
          onClose={() => setOverlay(null)}
        >
          <p className="modal-description">
            Files and filenames are encrypted here before upload. Your vault
            passphrase and unwrapped keys stay in this browser session.
          </p>
          <ul className="about-list">
            <li>
              <Check size={17} />
              Locking removes this workspace and its active key from application
              state.
            </li>
            <li>
              <Check size={17} />
              Your vault locks after 15 minutes without keyboard or pointer
              activity.
            </li>
            <li>
              <Info size={17} />
              The service can still see file sizes, providers and retention
              dates.
            </li>
            <li>
              <Info size={17} />
              Keep your vault passphrase safe. It cannot be reset to recover
              existing files.
            </li>
          </ul>
          <button
            className="button button-secondary full-width"
            type="button"
            onClick={onSignOut}
          >
            <LogOut size={16} />
            Sign out of this device
          </button>
        </Modal>
      )}
      {overlay === "activity" && (
        <Modal
          title="Session activity"
          titleId="activity-heading"
          onClose={() => setOverlay(null)}
        >
          <p className="modal-description">
            Successful actions from this unlocked session. This list clears when
            you lock or sign out.
          </p>
          <ol className="activity-list">
            {activity.map((entry, index) => (
              <li key={`${index}-${entry}`}>
                <span className="activity-icon">
                  <History size={16} />
                </span>
                <div>
                  <p>{entry}</p>
                  <span>
                    {index === 0
                      ? "Latest in this session"
                      : "Earlier in this session"}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </Modal>
      )}
      {selectedFile && (
        <Modal
          title="File details"
          titleId="file-detail-heading"
          onClose={() => setSelectedFile(null)}
        >
          <div className="detail-file-heading">
            <FileTypeIcon file={selectedFile} />
            <div>
              <h3>{selectedFile.name}</h3>
              <p>{STATUS_LABELS[selectedFile.status]}</p>
            </div>
          </div>
          <dl className="file-detail-list">
            <div>
              <dt>Encrypted size</dt>
              <dd>{formatBytes(selectedFile.sizeBytes)}</dd>
            </div>
            <div>
              <dt>Storage location</dt>
              <dd>{PROVIDERS[selectedFile.provider].name}</dd>
            </div>
            <div>
              <dt>Added</dt>
              <dd>{formatDate(selectedFile.addedAt)}</dd>
            </div>
            <div>
              <dt>Expires</dt>
              <dd>{formatDate(selectedFile.expiresAt)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                {isCleanup(selectedFile, now) &&
                selectedFile.status === "available"
                  ? "Expired"
                  : STATUS_LABELS[selectedFile.status]}
              </dd>
            </div>
          </dl>
          <p className="preview-note">
            <Info size={16} />
            <span>
              {selectedFile.status === "pending"
                ? "This upload has not been confirmed. It cannot be downloaded yet."
                : "Downloads are decrypted and verified on this device. Deletion is permanent."}
            </span>
          </p>
          <div className="detail-actions">
            <button
              className="button button-secondary"
              type="button"
              disabled={busy || !canDelete(selectedFile)}
              onClick={() => {
                setDeletingFiles([selectedFile]);
                setSelectedFile(null);
              }}
            >
              <Trash2 size={16} />
              Delete file
            </button>
            <button
              className="button button-primary"
              type="button"
              disabled={
                busy ||
                !canDownload(selectedFile, now) ||
                selectedFile.nameUnreadable
              }
              onClick={() => void download(selectedFile)}
            >
              <ArrowDownToLine size={16} />
              {busy ? "Working..." : "Download"}
            </button>
          </div>
        </Modal>
      )}
      {deletingFiles.length > 0 && (
        <Modal
          title={
            deletingFiles.length === 1
              ? "Permanently delete this file?"
              : `Delete ${deletingFiles.length} files?`
          }
          titleId="delete-heading"
          onClose={() => {
            if (!busy) setDeletingFiles([]);
          }}
        >
          <p className="modal-description">
            {deletingFiles.length === 1 ? (
              <strong>{deletingFiles[0].name}</strong>
            ) : (
              "These files"
            )}{" "}
            will be permanently deleted. You cannot restore them from this
            vault.
          </p>
          <div className="modal-footer">
            <button
              className="button button-secondary"
              type="button"
              disabled={busy}
              onClick={() => setDeletingFiles([])}
            >
              Keep files
            </button>
            <button
              className="button button-danger"
              type="button"
              disabled={busy}
              onClick={() => void confirmDeletion()}
            >
              {busy ? "Requesting deletion..." : "Delete permanently"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
