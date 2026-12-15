import { ArrowDownToLine, Clock3, RotateCcw, Trash2 } from "lucide-react";
import { DAY_MS, formatBytes, formatDate, PROVIDERS, type PreviewFile } from "../mock-data";

interface FileInspectorProps {
  file: PreviewFile;
  onTrash: (file: PreviewFile) => void;
  onRestore: (id: string) => void;
  onRemove: (file: PreviewFile) => void;
  onDownload: (file: PreviewFile) => void;
}

export function FileInspector({ file, onTrash, onRestore, onRemove, onDownload }: FileInspectorProps) {
  const daysLeft = Math.max(0, Math.ceil((file.expiresAt - Date.now()) / DAY_MS));
  const retentionDays = Math.max(1, Math.ceil((file.expiresAt - file.addedAt) / DAY_MS));
  const extension = file.name.split(".").pop()?.toUpperCase() || "FILE";
  return (
    <aside className="file-inspector" aria-label="Selected file details">
      <div className="inspector-heading"><span>FILE DETAILS</span><span className="inspector-index">{file.id.startsWith("sample-") ? file.id.replace("sample-", "").padStart(2, "0") : "NEW"}</span></div>
      <div className={"file-cover " + file.kind} aria-hidden="true"><div className="cover-document"><span className="document-topline">OMNISTORE<span>FILE RECORD</span></span><strong>{extension}</strong><div className="document-lines"><i /><i /><i /></div><span className="document-bottomline">PERSONAL VAULT<span>01</span></span></div><span className="cover-caption">METADATA PREVIEW</span></div>
      <h2>{file.name}</h2>
      <p className="inspector-subtitle">{extension} file<span>/</span>{formatBytes(file.sizeBytes)}</p>
      <dl className="inspector-metadata"><div><dt>Storage location</dt><dd><i className={"provider-dot " + file.provider} />{PROVIDERS[file.provider].name}</dd></div><div><dt>Added</dt><dd>{formatDate(file.addedAt)}</dd></div><div><dt>Status</dt><dd>{file.trashed ? "In trash" : "Sample file"}</dd></div></dl>
      <section className={"retention-detail " + (daysLeft <= 7 ? "due" : "")} aria-label="File retention">
        <div><Clock3 size={15} /><span>Retention</span><strong>{daysLeft} days left</strong></div>
        <progress value={Math.min(daysLeft, retentionDays)} max={retentionDays} aria-label={daysLeft + " days remaining in retention period"} />
        <p>Expires {formatDate(file.expiresAt)}</p>
      </section>
      <div className="inspector-actions">{file.trashed ? <><button className="button button-primary full-width" type="button" onClick={() => onRestore(file.id)}><RotateCcw size={16} />Restore file</button><button className="text-action danger" type="button" onClick={() => onRemove(file)}><Trash2 size={14} />Remove from preview</button></> : <><button className="button button-secondary full-width" type="button" onClick={() => onDownload(file)}><ArrowDownToLine size={16} />Download sample note</button><button className="text-action" type="button" onClick={() => onTrash(file)}><Trash2 size={14} />Move to trash</button></>}</div>
      <p className="inspector-footnote">Sample metadata. The original file is not stored here.</p>
    </aside>
  );
}
