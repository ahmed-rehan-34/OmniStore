import {
  ArrowUpRight,
  Clock3,
  FolderClosed,
  HelpCircle,
  Layers3,
  LockKeyhole,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  formatBytes,
  PROVIDERS,
  type PreviewFile,
  type Provider,
  type VaultView,
} from "../mock-data";

interface SidebarProps {
  view: VaultView;
  files: PreviewFile[];
  onNavigate: (view: VaultView) => void;
  onLock: () => void;
  onAbout: () => void;
  onProviders: () => void;
}

export function Sidebar({
  view,
  files,
  onNavigate,
  onLock,
  onAbout,
  onProviders,
}: SidebarProps) {
  const activeFiles = files.filter((file) => !file.trashed);
  const usedBytes = activeFiles.reduce(
    (total, file) => total + file.sizeBytes,
    0,
  );
  const expiringCount = activeFiles.filter(
    (file) => file.expiresAt - Date.now() <= 7 * 86_400_000,
  ).length;
  const navigation = [
    {
      id: "files",
      label: "My files",
      icon: FolderClosed,
      count: activeFiles.length,
    },
    {
      id: "expiring",
      label: "Expiring soon",
      icon: Clock3,
      count: expiringCount,
    },
    {
      id: "trash",
      label: "Trash",
      icon: Trash2,
      count: files.filter((file) => file.trashed).length,
    },
  ] as const;

  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      <a className="brand" href="#main-content" aria-label="OmniStore home">
        <span className="brand-mark">
          <Layers3 size={25} strokeWidth={1.7} />
        </span>
        <span>
          OmniStore<span className="brand-caption">YOUR PERSONAL VAULT</span>
        </span>
      </a>

      <div className="sidebar-navigation">
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Vault navigation">
          {navigation.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${view === id ? "active" : ""}`}
              aria-current={view === id ? "page" : undefined}
              onClick={() => onNavigate(id)}
            >
              <Icon size={19} strokeWidth={1.7} />
              <span>{label}</span>
              <span className="nav-count">{count}</span>
            </button>
          ))}
        </nav>
        <button className="provider-nav" type="button" onClick={onProviders}>
          <span className="provider-nav-icon">
            <Layers3 size={17} />
          </span>
          Storage providers
          <ArrowUpRight size={15} />
        </button>
      </div>

      <div className="sidebar-bottom">
        <div className="storage-card">
          <div className="storage-card-heading">
            <span>Across your clouds</span>
            <Layers3 size={15} />
          </div>
          <p className="storage-total">
            {formatBytes(usedBytes)}
            <span>sample storage</span>
          </p>
          <div
            className="storage-bar"
            role="img"
            aria-label="Sample storage distribution by provider"
          >
            {(Object.keys(PROVIDERS) as Provider[]).map((provider) => {
              const bytes = activeFiles
                .filter((file) => file.provider === provider)
                .reduce((total, file) => total + file.sizeBytes, 0);
              return (
                <span
                  key={provider}
                  className={`storage-segment ${provider}`}
                  style={{
                    flexGrow: bytes,
                    display: bytes ? undefined : "none",
                  }}
                />
              );
            })}
          </div>
          <div className="storage-legend">
            <span>
              <i className="provider-dot b2" />
              B2
            </span>
            <span>
              <i className="provider-dot r2" />
              R2
            </span>
            <span>
              <i className="provider-dot minio" />
              MinIO
            </span>
          </div>
        </div>
        <button className="sidebar-link" type="button" onClick={onAbout}>
          <HelpCircle size={17} />
          About this preview
        </button>
        <button
          className="profile-button"
          type="button"
          onClick={onLock}
          aria-label="Lock vault preview"
        >
          <span className="avatar">AR</span>
          <span className="profile-name">
            Ahmed Rehan<span>Personal workspace</span>
          </span>
          <LockKeyhole size={17} />
        </button>
        <div className="sidebar-footnote">
          <ShieldCheck size={13} />
          Built around your privacy
        </div>
      </div>
    </aside>
  );
}
