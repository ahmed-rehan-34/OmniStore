import { useLayoutEffect, useRef } from "react";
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
  selectedIds: Set<string>;
  isTrash: boolean;
  sortDirection: "newest" | "oldest";
  onToggleSort: () => void;
  onSelect: (file: PreviewFile) => void;
  onToggleSelection: (id: string) => void;
  onToggleAll: () => void;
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
    <span className={"file-icon " + category}>
      <Icon size={23} strokeWidth={1.7} />
    </span>
  );
}

export function EmptyFiles({
  isTrash,
  onClearFilters,
}: {
  isTrash: boolean;
  onClearFilters: () => void;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <FolderSearch size={39} strokeWidth={1.4} />
      </span>
      <h3>No files here yet</h3>
      <p>
        {isTrash
          ? "Files you move to trash will appear here."
          : "Try another search or clear your filters."}
      </p>
      <button
        className="button button-secondary"
        type="button"
        onClick={onClearFilters}
      >
        Clear filters
      </button>
    </div>
  );
}

export function FileTable({
  files,
  selectedIds,
  isTrash,
  sortDirection,
  onToggleSort,
  onSelect,
  onToggleSelection,
  onToggleAll,
  onDetails,
  onRestore,
  onClearFilters,
}: FileTableProps) {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedCount = files.filter((file) => selectedIds.has(file.id)).length;
  useLayoutEffect(() => {
    if (selectAllRef.current)
      selectAllRef.current.indeterminate =
        selectedCount > 0 && selectedCount < files.length;
  }, [selectedCount, files.length]);
  if (!files.length)
    return <EmptyFiles isTrash={isTrash} onClearFilters={onClearFilters} />;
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
            <th className="checkbox-cell" scope="col">
              <input
                ref={selectAllRef}
                type="checkbox"
                aria-label="Select all visible files"
                checked={selectedCount === files.length}
                onChange={onToggleAll}
              />
            </th>
            <th className="name-cell" scope="col">
              Name
            </th>
            <th className="location-cell" scope="col">
              Location
            </th>
            <th className="size-cell" scope="col">
              File size
            </th>
            <th
              className="date-cell"
              scope="col"
              aria-sort={
                sortDirection === "newest" ? "descending" : "ascending"
              }
            >
              <button
                className="sort-button"
                type="button"
                onClick={onToggleSort}
              >
                Date added
                {sortDirection === "newest" ? (
                  <ArrowDown size={14} />
                ) : (
                  <ArrowUp size={14} />
                )}
                <span className="sr-only">, {sortDirection} first</span>
              </button>
            </th>
            <th className="retention-cell" scope="col">
              Retention
            </th>
            <th className="file-actions" scope="col">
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
            return (
              <tr
                key={file.id}
                className={
                  selectedIds.has(file.id) ? "selected-row" : undefined
                }
              >
                <td className="checkbox-cell">
                  <input
                    type="checkbox"
                    aria-label={"Select " + file.name}
                    checked={selectedIds.has(file.id)}
                    onChange={() => onToggleSelection(file.id)}
                  />
                </td>
                <td className="name-cell">
                  <button
                    className="file-name-button"
                    type="button"
                    onClick={() => onSelect(file)}
                    onDoubleClick={() => onDetails(file)}
                  >
                    <FileTypeIcon file={file} />
                    <span className="file-name">
                      {file.name}
                      <span className="mobile-file-meta">
                        {formatBytes(file.sizeBytes)} &middot;{" "}
                        {PROVIDERS[file.provider].name}
                      </span>
                    </span>
                  </button>
                </td>
                <td className="location-cell">
                  <span className={"provider-badge " + file.provider}>
                    <i />
                    {PROVIDERS[file.provider].name}
                  </span>
                </td>
                <td className="size-cell muted-cell">
                  {formatBytes(file.sizeBytes)}
                </td>
                <td className="date-cell muted-cell">
                  {formatDate(file.addedAt)}
                </td>
                <td className="retention-cell">
                  <span
                    className={"retention " + (daysLeft <= 7 ? "expiring" : "")}
                  >
                    {daysLeft} days left
                  </span>
                </td>
                <td className="file-actions">
                  {isTrash && (
                    <button
                      className="icon-button restore-button"
                      type="button"
                      aria-label={"Restore " + file.name}
                      title="Restore file"
                      onClick={() => onRestore(file.id)}
                    >
                      <RotateCcw size={17} />
                    </button>
                  )}
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={"Details for " + file.name}
                    onClick={() => onDetails(file)}
                  >
                    <MoreHorizontal size={21} />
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
