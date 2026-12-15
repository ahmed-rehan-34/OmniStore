import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Cloud,
  FolderClosed,
  History,
  Info,
  Layers3,
  LockKeyhole,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { FileTable, FileTypeIcon } from "./components/FileTable";
import { Modal } from "./components/Modal";
import { Sidebar } from "./components/Sidebar";
import { UploadDialog } from "./components/UploadDialog";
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
        <Layers3 size={26} />
        OmniStore
      </a>
      <div className="locked-card" id="unlock">
        <span className="eyebrow">YOUR PERSONAL SPACE</span>
        <div className="locked-illustration">
          <div className="lock-orbit orbit-one" />
          <div className="lock-orbit orbit-two" />
          <span>
            <LockKeyhole size={38} strokeWidth={1.4} />
          </span>
        </div>
        <h1>A little peace of mind.</h1>
        <p>
          This is the locked vault preview. In the finished app, your vault
          passphrase will unlock your files in your browser.
        </p>
        <button
          className="button button-primary"
          type="button"
          onClick={onUnlock}
        >
          Return to vault preview
          <ArrowRight size={17} />
        </button>
        <div className="lock-disclaimer">
          <Info size={14} />
          Preview only · No authentication or encryption yet
        </div>
      </div>
    </main>
  );
}

export function App() {
  const [files, setFiles] = useState(createSampleFiles);
  const [view, setView] = useState<VaultView>("files");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [providerFilter, setProviderFilter] = useState<Provider | "all">("all");
  const [sortDirection, setSortDirection] = useState<"newest" | "oldest">(
    "newest",
  );
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [selectedFile, setSelectedFile] = useState<PreviewFile | null>(null);
  const [deletingFile, setDeletingFile] = useState<PreviewFile | null>(null);
  const [toast, setToast] = useState("");
  const [locked, setLocked] = useState(false);
  const [activity, setActivity] = useState<string[]>([
    "Opened the vault preview with eight sample files.",
  ]);

  const activeFiles = files.filter((file) => !file.trashed);
  const usedBytes = activeFiles.reduce(
    (total, file) => total + file.sizeBytes,
    0,
  );
  const expiringFiles = activeFiles.filter(
    (file) => file.expiresAt - Date.now() <= 7 * DAY_MS,
  );
  const viewFiles = files.filter((file) =>
    view === "trash"
      ? file.trashed
      : !file.trashed &&
        (view !== "expiring" || file.expiresAt - Date.now() <= 7 * DAY_MS),
  );
  const matchingFiles = viewFiles.filter(
    (file) =>
      file.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (category === "all" || file.kind === category) &&
      (providerFilter === "all" || file.provider === providerFilter),
  );
  const visibleFiles = [...matchingFiles].sort((a, b) =>
    sortDirection === "newest" ? b.addedAt - a.addedAt : a.addedAt - b.addedAt,
  );
  const viewTitle =
    view === "trash"
      ? "A little room to reconsider."
      : view === "expiring"
        ? "Nothing stays longer than it should."
        : "Your files. Your space.";
  const viewDescription =
    view === "trash"
      ? "Restore a sample file, or remove it from this preview."
      : view === "expiring"
        ? "A quick look at files reaching the end of their retention period."
        : "A quieter home for your files, wherever they live.";

  function clearFilters() {
    setQuery("");
    setCategory("all");
    setProviderFilter("all");
  }

  function navigate(nextView: VaultView) {
    setView(nextView);
    clearFilters();
  }

  function lockPreview() {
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
    notify(
      `${file.name} added to the preview. No file contents were uploaded.`,
    );
  }

  function trashFile(file: PreviewFile) {
    setFiles((current) =>
      current.map((item) =>
        item.id === file.id ? { ...item, trashed: true } : item,
      ),
    );
    setSelectedFile(null);
    notify(`${file.name} moved to preview trash.`);
  }

  function restoreFile(id: string) {
    setFiles((current) =>
      current.map((file) =>
        file.id === id ? { ...file, trashed: false } : file,
      ),
    );
    setSelectedFile(null);
    notify("File restored to the preview vault.");
  }

  function downloadSampleNote(file: PreviewFile) {
    const text = `OmniStore UI preview\n\nSample file: ${file.name}\nSample size: ${formatBytes(file.sizeBytes)}\nSample provider: ${PROVIDERS[file.provider].name}\n\nThis is a preview note, not the original file. No real file was retrieved, encrypted, decrypted or uploaded.\n`;
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${file.name}.preview.txt`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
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
      <Sidebar
        view={view}
        files={files}
        onNavigate={navigate}
        onLock={lockPreview}
        onAbout={() => setOverlay("about")}
        onProviders={() => setOverlay("providers")}
      />
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <FolderClosed size={16} />
            <span>Personal workspace</span>
            <ChevronRight size={13} />
            <strong>
              {view === "trash"
                ? "Trash"
                : view === "expiring"
                  ? "Expiring soon"
                  : "My vault"}
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="preview-pill">
              <i />
              Design preview
            </span>
            <span className="topbar-divider" />
            <button
              className="icon-button"
              type="button"
              aria-label="View preview activity"
              onClick={() => setOverlay("activity")}
            >
              <History size={19} />
            </button>
            <button
              className="icon-button mobile-lock"
              type="button"
              aria-label="Lock vault preview"
              onClick={lockPreview}
            >
              <LockKeyhole size={17} />
            </button>
            <button
              className="topbar-avatar"
              type="button"
              aria-label="About Ahmed's preview workspace"
              onClick={() => setOverlay("about")}
            >
              AR
            </button>
          </div>
        </header>

        <main className="main-content" id="main-content" tabIndex={-1}>
          <section className="page-heading" aria-label="Vault overview">
            <div>
              <span className="eyebrow">WELCOME BACK, AHMED</span>
              <h1>{viewTitle}</h1>
              <p>{viewDescription}</p>
            </div>
            <button
              className="button button-primary upload-button"
              type="button"
              onClick={() => setOverlay("upload")}
            >
              <Plus size={19} />
              Upload file
            </button>
          </section>

          <div className="preview-banner">
            <span className="preview-banner-icon">
              <Info size={16} />
            </span>
            <p>
              <strong>A first look at your vault.</strong> Sample data only —
              encryption and cloud storage are not connected.
            </p>
            <button type="button" onClick={() => setOverlay("about")}>
              About preview
              <ArrowUpRight size={14} />
            </button>
          </div>

          <section className="stats-grid" aria-label="Sample vault statistics">
            <article className="stat-card">
              <div className="stat-top">
                <span>Total files</span>
                <span className="stat-icon">
                  <FolderClosed size={18} />
                </span>
              </div>
              <div className="stat-value">
                {activeFiles.length}
                <span>files</span>
              </div>
              <p>Everything in your personal vault</p>
            </article>
            <article className="stat-card">
              <div className="stat-top">
                <span>Storage used</span>
                <span className="stat-icon">
                  <Cloud size={19} />
                </span>
              </div>
              <div className="stat-value">
                {formatBytes(usedBytes).split(" ")[0]}
                <span>{formatBytes(usedBytes).split(" ")[1]}</span>
              </div>
              <p>
                Across {new Set(activeFiles.map((file) => file.provider)).size}{" "}
                sample storage providers
              </p>
            </article>
            <article className="stat-card expiry-card">
              <div className="stat-top">
                <span>Expiring soon</span>
                <span className="stat-icon">
                  <Clock3 size={19} />
                </span>
              </div>
              <div className="stat-value">
                {expiringFiles.length}
                <span>files</span>
              </div>
              <button
                className="stat-link"
                type="button"
                onClick={() => navigate("expiring")}
              >
                Reaching expiry in the next 7 days
                <ArrowUpRight size={14} />
              </button>
            </article>
          </section>

          <section className="files-section" aria-labelledby="files-heading">
            <div className="section-heading">
              <div>
                <h2 id="files-heading">
                  {view === "trash"
                    ? "Trash"
                    : view === "expiring"
                      ? "Expiring soon"
                      : "Your files"}
                  <span className="count-badge">{viewFiles.length}</span>
                </h2>
                <p>
                  {view === "trash"
                    ? "Changes here affect sample metadata only."
                    : "Organized in one place. Stored across your clouds."}
                </p>
              </div>
              <span className="sample-label">
                <span />
                SAMPLE WORKSPACE
              </span>
            </div>
            <div className="file-toolbar">
              <div
                className="category-tabs"
                role="group"
                aria-label="Filter by file type"
              >
                {CATEGORIES.map(({ id, label }) => (
                  <button
                    key={id}
                    className={`category-tab ${category === id ? "selected" : ""}`}
                    type="button"
                    aria-pressed={category === id}
                    onClick={() => setCategory(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="file-tools">
                <label className="search-box">
                  <Search size={16} />
                  <span className="sr-only">Search files</span>
                  <input
                    type="search"
                    placeholder="Search files…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <label className="provider-filter">
                  <SlidersHorizontal size={15} />
                  <span className="sr-only">Filter by provider</span>
                  <select
                    aria-label="Filter by provider"
                    value={providerFilter}
                    onChange={(event) =>
                      setProviderFilter(event.target.value as Provider | "all")
                    }
                  >
                    <option value="all">All providers</option>
                    <option value="b2">Backblaze B2</option>
                    <option value="r2">Cloudflare R2</option>
                    <option value="minio">MinIO</option>
                  </select>
                  <ChevronDown size={13} />
                </label>
              </div>
            </div>
            <FileTable
              files={visibleFiles}
              isTrash={view === "trash"}
              sortDirection={sortDirection}
              onToggleSort={() =>
                setSortDirection((current) =>
                  current === "newest" ? "oldest" : "newest",
                )
              }
              onDetails={setSelectedFile}
              onRestore={restoreFile}
              onClearFilters={clearFilters}
            />
            <div className="table-footer">
              <span>
                Showing {visibleFiles.length} of {viewFiles.length}{" "}
                {viewFiles.length === 1 ? "file" : "files"}
              </span>
              <span>
                <ShieldCheck size={14} />
                Sample metadata · resets on refresh
              </span>
            </div>
          </section>

          <footer className="workspace-footer">
            <span>
              <Layers3 size={15} />
              One vault. A world of storage.
            </span>
            <span>
              OmniStore<span className="footer-dot">·</span>Interface preview 01
            </span>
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
            A preview of the providers behind your vault. No live connections
            are configured in this interface.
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
          title="A first look at OmniStore"
          titleId="about-heading"
          onClose={() => setOverlay(null)}
        >
          <div className="about-mark">
            <Layers3 size={31} />
          </div>
          <p className="modal-description">
            Your files, across clouds, in one personal vault. This mockup is for
            refining the experience before connecting the real services.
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
