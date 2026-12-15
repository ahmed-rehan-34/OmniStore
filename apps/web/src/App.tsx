import { useState } from "react";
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
  LockKeyhole,
  PanelRight,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { FileTable, FileTypeIcon } from "./components/FileTable";
import { FileGrid } from "./components/FileGrid";
import { FileInspector } from "./components/FileInspector";
import { Modal } from "./components/Modal";
import { StorageMap } from "./components/StorageMap";
import { VaultHeader } from "./components/VaultHeader";
import { UploadDialog } from "./components/UploadDialog";
import { useViewNavigation } from "./hooks/useViewNavigation";
import {
  createSampleFiles,
  DAY_MS,
  formatBytes,
  formatDate,
  PROVIDERS,
  type FileKind,
  type PreviewFile,
  type Provider,
  type VaultView,
} from "./mock-data";

type Overlay = "upload" | "providers" | "about" | "activity" | null;
type Category = "all" | FileKind;
const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: "all", label: "All files" },
  { id: "document", label: "Documents" },
  { id: "image", label: "Images" },
  { id: "archive", label: "Archives" },
];

function LockedPreview({ onUnlock }: { onUnlock: () => void }) {
  return (
    <main className="locked-page">
      <a className="locked-brand" href="#unlock">
        <span className="brand-mark" aria-hidden="true" />
        OmniStore
      </a>
      <div className="locked-card" id="unlock">
        <span className="locked-icon">
          <LockKeyhole size={32} strokeWidth={1.6} />
        </span>
        <h1>Vault locked</h1>
        <p>
          This screen hides the file list. Authentication and encryption are not
          connected in this preview.
        </p>
        <button
          className="button button-primary"
          type="button"
          onClick={onUnlock}
        >
          Return to vault preview
          <ArrowRight size={16} />
        </button>
        <span className="lock-disclaimer">UI preview only</span>
      </div>
    </main>
  );
}

export function App() {
  const { contentRef, transitionTo, cancelTransition } = useViewNavigation();
  const [files, setFiles] = useState(createSampleFiles);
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
  const [selectedFile, setSelectedFile] = useState<PreviewFile | null>(null);
  const [deletingFile, setDeletingFile] = useState<PreviewFile | null>(null);
  const [toast, setToast] = useState("");
  const [locked, setLocked] = useState(false);
  const [activity, setActivity] = useState<string[]>([
    "Opened the preview with eight sample files.",
  ]);

  const viewFiles = files.filter((file) =>
    view === "trash"
      ? file.trashed
      : !file.trashed &&
        (view !== "expiring" || file.expiresAt - Date.now() <= 7 * DAY_MS),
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
  const inspectedFile = selectedFiles.length === 1 ? selectedFiles[0] : null;
  const viewTitle =
    view === "trash"
      ? "Trash"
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
  function navigate(nextView: VaultView) {
    setView(nextView);
    clearFilters();
  }
  function navigateFromHeader(nextView: VaultView) {
    if (nextView === view) {
      cancelTransition();
      return;
    }
    transitionTo(() => navigate(nextView));
  }
  function selectFile(file: PreviewFile) {
    setSelectedIds(new Set([file.id]));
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
  function lockPreview() {
    cancelTransition();
    setOverlay(null);
    setSelectedFile(null);
    setDeletingFile(null);
    setLocked(true);
  }
  function notify(message: string) {
    setToast(message);
    setActivity((current) => [message, ...current].slice(0, 20));
  }
  function addFile(file: PreviewFile) {
    setFiles((current) => [file, ...current]);
    setOverlay(null);
    navigate("files");
    setSelectedIds(new Set([file.id]));
    notify(
      file.name + " added to the preview. No file contents were uploaded.",
    );
  }
  function trashFile(file: PreviewFile) {
    setFiles((current) =>
      current.map((item) =>
        item.id === file.id ? { ...item, trashed: true } : item,
      ),
    );
    setSelectedFile(null);
    clearSelection();
    notify(file.name + " moved to preview trash.");
  }
  function trashSelection() {
    const ids = new Set(selectedFiles.map((file) => file.id));
    setFiles((current) =>
      current.map((file) =>
        ids.has(file.id) ? { ...file, trashed: true } : file,
      ),
    );
    clearSelection();
    notify(selectedFiles.length + " files moved to preview trash.");
  }
  function restoreFile(id: string) {
    setFiles((current) =>
      current.map((file) =>
        file.id === id ? { ...file, trashed: false } : file,
      ),
    );
    setSelectedFile(null);
    clearSelection();
    notify("File restored to the preview vault.");
  }
  function restoreSelection() {
    const ids = new Set(selectedFiles.map((file) => file.id));
    setFiles((current) =>
      current.map((file) =>
        ids.has(file.id) ? { ...file, trashed: false } : file,
      ),
    );
    clearSelection();
    notify(selectedFiles.length + " files restored to the preview.");
  }
  function downloadSampleNote(file: PreviewFile) {
    const text = [
      "OmniStore UI preview",
      "",
      "Sample file: " + file.name,
      "Sample size: " + formatBytes(file.sizeBytes),
      "Sample provider: " + PROVIDERS[file.provider].name,
      "",
      "This is a preview note, not the original file. No file was retrieved, encrypted or uploaded.",
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name + ".preview.txt";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(
      "Downloaded a sample note. Original-file downloads are not connected yet.",
    );
  }
  if (locked) return <LockedPreview onUnlock={() => setLocked(false)} />;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to files
      </a>
      <VaultHeader
        view={view}
        files={files}
        onNavigate={navigateFromHeader}
        onUpload={() => setOverlay("upload")}
        onLock={lockPreview}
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
                Ahmed Rehan <span>/</span> Personal workspace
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
                  : view === "trash"
                    ? "Removed from your vault"
                    : "Stored across " +
                      new Set(viewFiles.map((file) => file.provider)).size +
                      " locations"}
              </p>
            </div>
            <div className="heading-tools">
              <button
                className="preview-label"
                type="button"
                onClick={() => setOverlay("about")}
              >
                <span />
                Interface preview
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="View preview activity"
                title="Preview activity"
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
                {inspectedFile && (
                  <button
                    type="button"
                    onClick={() => downloadSampleNote(inspectedFile)}
                  >
                    <ArrowDownToLine size={17} />
                    <span>Sample note</span>
                  </button>
                )}
                {view === "trash" ? (
                  <button type="button" onClick={restoreSelection}>
                    <RotateCcw size={17} />
                    <span>Restore selected</span>
                  </button>
                ) : (
                  <button type="button" onClick={trashSelection}>
                    <Trash2 size={17} />
                    <span>Move to trash</span>
                  </button>
                )}
              </div>
            )}
            <div
              className={
                showInspector && inspectedFile
                  ? "file-workbench with-inspector"
                  : "file-workbench"
              }
            >
              <div className="file-browser">
                {layout === "list" ? (
                  <FileTable
                    files={visibleFiles}
                    selectedIds={selectedIds}
                    isTrash={view === "trash"}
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
                    onRestore={restoreFile}
                    onClearFilters={clearFilters}
                  />
                ) : (
                  <FileGrid
                    files={visibleFiles}
                    selectedIds={selectedIds}
                    isTrash={view === "trash"}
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
                  onTrash={trashFile}
                  onRestore={restoreFile}
                  onRemove={setDeletingFile}
                  onDownload={downloadSampleNote}
                />
              )}
            </div>
            <div className="table-footer">
              <span>
                {visibleFiles.length} of {viewFiles.length} files
              </span>
              <span>Sample metadata. Changes reset on refresh.</span>
            </div>
          </section>
          <footer className="preview-footer">
            <span>
              <Info size={13} />
              No encryption or cloud transfers in this preview.
            </span>
            <button type="button" onClick={() => setOverlay("about")}>
              Preview notes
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
        <UploadDialog onClose={() => setOverlay(null)} onAdd={addFile} />
      )}
      {overlay === "providers" && (
        <Modal
          title="Your storage providers"
          titleId="providers-heading"
          onClose={() => setOverlay(null)}
        >
          <p className="modal-description">
            The sample files are assigned to these locations. No live storage
            connections are configured.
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
                <span className="sample-tag">Sample</span>
              </div>
            ))}
          </div>
          <p className="preview-note">
            <Info size={16} />
            <span>
              Connection status, live usage and costs will come from the backend
              in a later feature.
            </span>
          </p>
        </Modal>
      )}
      {overlay === "about" && (
        <Modal
          title="About the preview"
          titleId="about-heading"
          onClose={() => setOverlay(null)}
        >
          <div className="about-mark">
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <p className="modal-description">
            This mockup uses sample metadata. Search, filter, add and organize
            files to review the interface.
          </p>
          <ul className="about-list">
            <li>
              <Check size={17} />
              Try search, filters, file details and the upload dialog.
            </li>
            <li>
              <Check size={17} />
              Move sample files to trash and restore them.
            </li>
            <li>
              <Info size={17} />
              No sign-in, encryption, cloud transfer or automatic deletion yet.
            </li>
            <li>
              <Info size={17} />
              File selection uses metadata only. Refresh resets the preview.
            </li>
          </ul>
          <button
            className="button button-primary full-width"
            type="button"
            onClick={() => setOverlay(null)}
          >
            Back to my vault
            <ArrowRight size={16} />
          </button>
        </Modal>
      )}
      {overlay === "activity" && (
        <Modal
          title="Preview activity"
          titleId="activity-heading"
          onClose={() => setOverlay(null)}
        >
          <p className="modal-description">
            Actions from this browser session. This is a UI activity preview,
            not a server audit log.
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
              <p>Sample file metadata</p>
            </div>
          </div>
          <dl className="file-detail-list">
            <div>
              <dt>File size</dt>
              <dd>{formatBytes(selectedFile.sizeBytes)}</dd>
            </div>
            <div>
              <dt>Sample provider</dt>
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
              <dt>Preview status</dt>
              <dd>
                {selectedFile.trashed ? "In trash" : "Available in preview"}
              </dd>
            </div>
          </dl>
          <p className="preview-note">
            <Info size={16} />
            <span>
              The original file is not stored here. Download creates an
              explanatory text note only.
            </span>
          </p>
          <div className="detail-actions">
            {selectedFile.trashed ? (
              <>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => restoreFile(selectedFile.id)}
                >
                  <RotateCcw size={16} />
                  Restore
                </button>
                <button
                  className="button button-danger"
                  type="button"
                  onClick={() => {
                    setDeletingFile(selectedFile);
                    setSelectedFile(null);
                  }}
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
                  onClick={() => trashFile(selectedFile)}
                >
                  <Trash2 size={16} />
                  Move to trash
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => downloadSampleNote(selectedFile)}
                >
                  <ArrowDownToLine size={16} />
                  Sample note
                </button>
              </>
            )}
          </div>
        </Modal>
      )}

      {deletingFile && (
        <Modal
          title="Remove this sample file?"
          titleId="delete-heading"
          onClose={() => setDeletingFile(null)}
        >
          <p className="modal-description">
            <strong>{deletingFile.name}</strong> will be removed from this
            preview until you refresh. No real cloud file will be deleted.
          </p>
          <div className="modal-footer">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setDeletingFile(null)}
            >
              Cancel
            </button>
            <button
              className="button button-danger"
              type="button"
              onClick={() => {
                setFiles((current) =>
                  current.filter((file) => file.id !== deletingFile.id),
                );
                setDeletingFile(null);
                notify("Sample file removed from the preview.");
              }}
            >
              Remove sample
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
