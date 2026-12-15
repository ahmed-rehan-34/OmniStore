import { ArrowUpRight } from "lucide-react";
import {
  formatBytes,
  PROVIDERS,
  type PreviewFile,
  type Provider,
} from "../mock-data";
interface StorageMapProps {
  files: PreviewFile[];
  selected: Provider | "all";
  onFilter: (provider: Provider | "all") => void;
}
export function StorageMap({ files, selected, onFilter }: StorageMapProps) {
  const providers = Object.keys(PROVIDERS) as Provider[];
  return (
    <section
      className={"storage-map " + (selected !== "all" ? "is-filtered" : "")}
      aria-label="Sample storage distribution"
    >
      <div className="map-heading">
        <h2>Where your files live</h2>
        <button
          type="button"
          onClick={() => onFilter("all")}
          aria-pressed={selected === "all"}
        >
          All locations
          <ArrowUpRight size={13} />
        </button>
      </div>
      <div
        className="storage-lanes"
        role="group"
        aria-label="Filter by storage location"
      >
        {providers.map((provider) => {
          const items = files.filter((file) => file.provider === provider);
          const bytes = items.reduce((sum, file) => sum + file.sizeBytes, 0);
          return (
            <button
              key={provider}
              type="button"
              className={[
                "storage-lane",
                provider,
                selected === provider ? "selected" : "",
              ].join(" ")}
              style={{ flexGrow: bytes || 1 }}
              aria-label={"Filter by " + PROVIDERS[provider].name}
              aria-pressed={selected === provider}
              onClick={() => onFilter(selected === provider ? "all" : provider)}
            >
              <span className="lane-heading">
                <span>{PROVIDERS[provider].name}</span>
                <span className="lane-file-count">
                  {items.length} {items.length === 1 ? "file" : "files"}
                </span>
              </span>
              <span className="lane-blocks" aria-hidden="true">
                {items.length ? (
                  items.map((file) => (
                    <span
                      key={file.id}
                      style={{ flexGrow: file.sizeBytes }}
                      title={file.name + " / " + formatBytes(file.sizeBytes)}
                    />
                  ))
                ) : (
                  <span className="empty-lane" />
                )}
              </span>
              <span className="lane-footer">
                <strong>{formatBytes(bytes)}</strong>
                <span>
                  {provider === "minio" ? "Local storage" : "Cloud storage"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
