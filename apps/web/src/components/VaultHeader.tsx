import type { CSSProperties } from "react";
import {
  Clock3,
  Cloud,
  FolderClosed,
  HelpCircle,
  LockKeyhole,
  Plus,
  Trash2,
} from "lucide-react";
import { DAY_MS, type PreviewFile, type VaultView } from "../mock-data";

interface VaultHeaderProps {
  view: VaultView;
  files: PreviewFile[];
  onNavigate: (view: VaultView) => void;
  onUpload: () => void;
  onLock: () => void;
  onAbout: () => void;
  onProviders: () => void;
}

export function VaultHeader({
  view,
  files,
  onNavigate,
  onUpload,
  onLock,
  onAbout,
  onProviders,
}: VaultHeaderProps) {
  const active = files.filter((file) => !file.trashed);
  const navigation = [
    {
      id: "files",
      label: "My files",
      icon: FolderClosed,
      count: active.length,
    },
    {
      id: "expiring",
      label: "Expiring soon",
      icon: Clock3,
      count: active.filter((file) => file.expiresAt - Date.now() <= 7 * DAY_MS)
        .length,
    },
    {
      id: "trash",
      label: "Trash",
      icon: Trash2,
      count: files.filter((file) => file.trashed).length,
    },
  ] as const;
  const activeIndex = navigation.findIndex((item) => item.id === view);

  return (
    <header className="workspace-header">
      <div className="workspace-header-inner">
        <a className="brand" href="#main-content" aria-label="OmniStore home">
          <span className="brand-mark" aria-hidden="true" />
          <span>OmniStore</span>
        </a>
        <nav
          className="workspace-switch"
          aria-label="Vault navigation"
          style={{ "--nav-index": activeIndex } as CSSProperties}
        >
          <span className="workspace-switch-surface" aria-hidden="true" />
          {navigation.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              className={view === id ? "workspace-tab active" : "workspace-tab"}
              aria-current={view === id ? "page" : undefined}
              onClick={() => onNavigate(id)}
            >
              <Icon size={16} strokeWidth={1.7} />
              {label}
              <span className="workspace-tab-count">{count}</span>
            </button>
          ))}
        </nav>
        <div className="workspace-actions">
          <button
            className="icon-button workspace-utility"
            type="button"
            aria-label="Storage providers"
            title="Storage providers"
            onClick={onProviders}
          >
            <Cloud size={19} />
          </button>
          <button
            className="icon-button workspace-utility"
            type="button"
            aria-label="About the preview"
            title="About the preview"
            onClick={onAbout}
          >
            <HelpCircle size={18} />
          </button>
          <button
            className="button button-primary upload-action"
            type="button"
            onClick={onUpload}
          >
            <Plus size={17} />
            Upload file
          </button>
          <button
            className="workspace-avatar"
            type="button"
            aria-label="Lock vault preview"
            title="Lock vault preview"
            onClick={onLock}
          >
            <span>AR</span>
            <LockKeyhole size={11} />
          </button>
        </div>
      </div>
    </header>
  );
}
