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
import {
  isCleanup,
  isExpiring,
  type VaultFile,
  type VaultView,
} from "../lib/files";

interface VaultHeaderProps {
  view: VaultView;
  files: VaultFile[];
  userLabel: string;
  now: number;
  onNavigate: (view: VaultView) => void;
  onUpload: () => void;
  onLock: () => void;
  onAbout: () => void;
  onProviders: () => void;
}

export function VaultHeader({
  view,
  files,
  userLabel,
  now,
  onNavigate,
  onUpload,
  onLock,
  onAbout,
  onProviders,
}: VaultHeaderProps) {
  const active = files.filter((file) => !isCleanup(file, now));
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
      count: files.filter((file) => isExpiring(file, now)).length,
    },
    {
      id: "cleanup",
      label: "Cleanup",
      icon: Trash2,
      count: files.filter((file) => isCleanup(file, now)).length,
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
            aria-label="About your vault"
            title="About your vault"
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
            aria-label="Lock vault"
            title="Lock vault"
            onClick={onLock}
          >
            <span>{userLabel.slice(0, 2).toUpperCase()}</span>
            <LockKeyhole size={11} />
          </button>
        </div>
      </div>
    </header>
  );
}
