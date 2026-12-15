import {
  Archive,
  ArrowDown,
  ArrowUp,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderSearch,
  MoreHorizontal,
  RotateCcw,
} from "lucide-react";
import {
  DAY_MS,
  formatBytes,
  formatDate,
  PROVIDERS,
  type PreviewFile,
} from "../mock-data";

interface FileTableProps {
  files: PreviewFile[];
  selectedId?: string;
  isTrash: boolean;
  sortDirection: "newest" | "oldest";
  onToggleSort: () => void;
  onDetails: (file: PreviewFile) => void;
  onRestore: (id: string) => void;
  onClearFilters: () => void;
}

export function FileTypeIcon({ file }: { file: PreviewFile }) {
  const Icon =
    file.kind === "image"
      ? FileImage
      : file.kind === "archive"
        ? Archive
        : /\.(xlsx?|csv)$/i.test(file.name)
          ? FileSpreadsheet
          : FileText;
  const category = /\.pdf$/i.test(file.name) ? "pdf" : file.kind;
  return (
    <span className={`file-icon ${category}`}>
      <Icon size={21} strokeWidth={1.6} />
    </span>
  );
}

export function FileTable({
  files,
  selectedId,
  isTrash,
  sortDirection,
  onToggleSort,
  onDetails,
  onRestore,
  onClearFilters,
}: FileTableProps) {
  if (files.length === 0) {
    return (
      <div className="empty-state">
        <span className="empty-icon">
          <FolderSearch size={30} strokeWidth={1.4} />
        </span>
        <h3>No files here yet</h3>
        <p>
          {isTrash
            ? "Files you move to trash will appear here."
            : "Try another search or clear the filters to see your files."}
        </p>
        <button
          className="button button-secondary"
          onClick={onClearFilters}
          type="button"
        >
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Vault file list"
    >
      <table className="file-table">
        <caption className="sr-only">
          Sample files in your {isTrash ? "trash" : "vault"}
        </caption>
        <thead>
          <tr>
            <th scope="col">File name</th>
            <th scope="col">Provider</th>
            <th scope="col">Size</th>
            <th scope="col">
              <button
                className="sort-button"
                type="button"
                onClick={onToggleSort}
              >
                Date added
                {sortDirection === "newest" ? (
                  <ArrowDown size={13} />
                ) : (
                  <ArrowUp size={13} />
                )}
                <span className="sr-only">, {sortDirection} first</span>
              </button>
            </th>
            <th scope="col">Retention</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => {
            const daysLeft = Math.max(
              0,
              Math.ceil((file.expiresAt - Date.now()) / DAY_MS),
            );
            const isExpiring = daysLeft <= 7;
            return (
              <tr key={file.id} className={file.id === selectedId ? "selected-row" : undefined}>
                <td>
                  <button
                    className="file-name-button"
                    type="button"
                    aria-pressed={file.id === selectedId}
                    onClick={() => onDetails(file)}
                  >
                    <FileTypeIcon file={file} />
                    <span className="file-name">
                      {file.name}
                      <span>
                        {file.name.split(".").pop()?.toUpperCase()} ·{" "}
                        {formatBytes(file.sizeBytes)}
                      </span>
                    </span>
                  </button>
                </td>
                <td>
                  <span className={`provider-badge ${file.provider}`}>
                    <span className="provider-monogram">
                      {PROVIDERS[file.provider].shortName}
                    </span>
                    {file.provider === "b2"
                      ? "Backblaze"
                      : file.provider === "r2"
                        ? "Cloudflare"
                        : "MinIO"}
                  </span>
                </td>
                <td className="muted-cell">{formatBytes(file.sizeBytes)}</td>
                <td className="muted-cell">{formatDate(file.addedAt)}</td>
                <td>
                  <span className={`retention ${isExpiring ? "expiring" : ""}`}>
                    <i />
                    {daysLeft} days left
                  </span>
                </td>
                <td className="file-actions">
                  {isTrash && (
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={`Restore ${file.name}`}
                      title="Restore file"
                      onClick={() => onRestore(file.id)}
                    >
                      <RotateCcw size={16} />
                    </button>
                  )}
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`Details for ${file.name}`}
                    onClick={() => onDetails(file)}
                  >
                    <MoreHorizontal size={19} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
