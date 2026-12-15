import { MoreHorizontal } from "lucide-react";
import { FileTypeIcon, EmptyFiles } from "./FileTable";
import { formatBytes, PROVIDERS, type PreviewFile } from "../mock-data";

interface FileGridProps {
  files: PreviewFile[];
  selectedIds: Set<string>;
  isTrash: boolean;
  onSelect: (file: PreviewFile) => void;
  onToggleSelection: (id: string) => void;
  onDetails: (file: PreviewFile) => void;
  onClearFilters: () => void;
}

export function FileGrid({
  files,
  selectedIds,
  isTrash,
  onSelect,
  onToggleSelection,
  onDetails,
  onClearFilters,
}: FileGridProps) {
  if (!files.length)
    return <EmptyFiles isTrash={isTrash} onClearFilters={onClearFilters} />;
  return (
    <div className="file-grid" role="list" aria-label="Vault file grid">
      {files.map((file) => (
        <article
          key={file.id}
          role="listitem"
          className={[
            "file-card",
            selectedIds.has(file.id) ? "selected" : "",
          ].join(" ")}
        >
          <div className="file-card-heading">
            <input
              type="checkbox"
              aria-label={"Select " + file.name}
              checked={selectedIds.has(file.id)}
              onChange={() => onToggleSelection(file.id)}
            />
            <button
              className="icon-button"
              type="button"
              aria-label={"Details for " + file.name}
              onClick={() => onDetails(file)}
            >
              <MoreHorizontal size={20} />
            </button>
          </div>
          <button
            className="file-card-body"
            type="button"
            onClick={() => onSelect(file)}
            onDoubleClick={() => onDetails(file)}
          >
            <div className={"file-card-preview " + file.kind}>
              <FileTypeIcon file={file} />
              <span>{file.name.split(".").pop()?.toUpperCase()}</span>
            </div>
            <strong>{file.name}</strong>
            <span className="file-card-meta">
              {formatBytes(file.sizeBytes)}
              <span>&middot;</span>
              {PROVIDERS[file.provider].name}
            </span>
          </button>
        </article>
      ))}
    </div>
  );
}
