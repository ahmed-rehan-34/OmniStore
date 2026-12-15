import { ArrowUpRight, Clock3, FolderClosed, HelpCircle, LockKeyhole, Trash2 } from "lucide-react";
import { DAY_MS, formatBytes, PROVIDERS, type PreviewFile, type Provider, type VaultView } from "../mock-data";

interface SidebarProps {
  view: VaultView;
  files: PreviewFile[];
  onNavigate: (view: VaultView) => void;
  onLock: () => void;
  onAbout: () => void;
  onProviders: () => void;
}

export function Sidebar({ view, files, onNavigate, onLock, onAbout, onProviders }: SidebarProps) {
  const activeFiles = files.filter((file) => !file.trashed);
  const usedBytes = activeFiles.reduce((total, file) => total + file.sizeBytes, 0);
  const navigation = [
    { id: "files", label: "All files", icon: FolderClosed, count: activeFiles.length },
    { id: "expiring", label: "Expiring soon", icon: Clock3, count: activeFiles.filter((file) => file.expiresAt - Date.now() <= 7 * DAY_MS).length },
    { id: "trash", label: "Trash", icon: Trash2, count: files.filter((file) => file.trashed).length },
  ] as const;

  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      <a className="brand" href="#main-content" aria-label="OmniStore home">
        <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
        <span>OmniStore<span className="brand-caption">STORAGE WORKSPACE</span></span>
      </a>
      <div className="workspace-switcher"><span className="workspace-monogram">A</span><span>Ahmed's vault<small>Personal workspace</small></span><span className="workspace-number">01</span></div>
      <div className="sidebar-navigation">
        <p className="nav-label">LIBRARY</p>
        <nav aria-label="Vault navigation">
          {navigation.map(({ id, label, icon: Icon, count }) => (
            <button key={id} type="button" className={["nav-item", view === id ? "active" : ""].join(" ")} aria-current={view === id ? "page" : undefined} onClick={() => onNavigate(id)}>
              <Icon size={17} strokeWidth={1.6} /><span>{label}</span><span className="nav-count">{String(count).padStart(2, "0")}</span>
            </button>
          ))}
        </nav>
      </div>
      <div className="sidebar-providers">
        <button className="nav-label provider-nav" type="button" onClick={onProviders}><span>STORAGE LOCATIONS</span><ArrowUpRight size={12} /><span className="sr-only">Storage providers</span></button>
        {(Object.keys(PROVIDERS) as Provider[]).map((provider) => (
          <button key={provider} className="sidebar-provider" type="button" onClick={onProviders}>
            <i className={"provider-dot " + provider} /><span>{PROVIDERS[provider].name}</span><small>{activeFiles.filter((file) => file.provider === provider).length}</small>
          </button>
        ))}
        <p className="locations-note">Sample locations. Not connected.</p>
      </div>
      <div className="sidebar-bottom">
        <div className="storage-summary"><span>Stored across locations</span><strong>{formatBytes(usedBytes)}</strong><div className="storage-bar" role="img" aria-label="Sample storage distribution by provider">
          {(Object.keys(PROVIDERS) as Provider[]).map((provider) => {
            const bytes = activeFiles.filter((file) => file.provider === provider).reduce((total, file) => total + file.sizeBytes, 0);
            return <span key={provider} className={"storage-segment " + provider} style={{ flexGrow: bytes, display: bytes ? undefined : "none" }} />;
          })}
        </div></div>
        <button className="sidebar-link" type="button" onClick={onAbout}><HelpCircle size={16} />Preview notes<ArrowUpRight size={13} /></button>
        <button className="profile-button" type="button" onClick={onLock} aria-label="Lock vault preview"><span className="avatar">AR</span><span className="profile-name">Ahmed Rehan<span>Personal account</span></span><LockKeyhole size={16} /></button>
      </div>
    </aside>
  );
}
