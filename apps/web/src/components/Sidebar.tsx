import { Cloud, HelpCircle, LockKeyhole, Plus } from "lucide-react";
import { DAY_MS, type PreviewFile, type VaultView } from "../mock-data";
interface SidebarProps {
  view: VaultView;
  files: PreviewFile[];
  onNavigate: (view: VaultView) => void;
  onUpload: () => void;
  onLock: () => void;
  onAbout: () => void;
  onProviders: () => void;
}
export function Sidebar({
  view,
  files,
  onNavigate,
  onUpload,
  onLock,
  onAbout,
  onProviders,
}: SidebarProps) {
  const active = files.filter((file) => !file.trashed);
  const navigation = [
    { id: "files", label: "My files", count: active.length },
    {
      id: "expiring",
      label: "Expiring soon",
      count: active.filter((file) => file.expiresAt - Date.now() <= 7 * DAY_MS)
        .length,
    },
    {
      id: "trash",
      label: "Trash",
      count: files.filter((file) => file.trashed).length,
    },
  ] as const;
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <a className="brand" href="#main-content" aria-label="OmniStore home">
          <span className="brand-mark" aria-hidden="true" />
          <span>OmniStore</span>
        </a>
        <nav aria-label="Vault navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              type="button"
              className={view === item.id ? "nav-item active" : "nav-item"}
              aria-current={view === item.id ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
              <span>{item.count}</span>
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <button
            className="icon-button header-utility"
            type="button"
            aria-label="Storage providers"
            title="Storage providers"
            onClick={onProviders}
          >
            <Cloud size={19} />
          </button>
          <button
            className="icon-button header-utility"
            type="button"
            aria-label="About the preview"
            title="About the preview"
            onClick={onAbout}
          >
            <HelpCircle size={18} />
          </button>
          <button
            className="button button-primary header-upload"
            type="button"
            onClick={onUpload}
          >
            <Plus size={17} />
            Upload file
          </button>
          <button
            className="header-avatar"
            type="button"
            aria-label="Lock vault preview"
            title="Lock vault preview"
            onClick={onLock}
          >
            <span>AR</span>
            <LockKeyhole size={12} />
          </button>
        </div>
      </div>
    </header>
  );
}
