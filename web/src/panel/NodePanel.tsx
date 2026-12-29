import { useEffect, useState, type FormEvent } from 'react';

import type { NodeType } from '../api/client';
import type { CanvasNode } from '../canvas/OrbitNode';
import { detailFields, readDetails, webAddress, type Details } from './details';

export interface NodeDraft extends Details {
  title: string;
  typeId: string; // "" for no type
}

export interface NodeLink {
  id: string;
  label: string;
  outgoing: boolean;
  otherId: string;
  otherTitle: string;
}

interface Props {
  node: CanvasNode;
  types: NodeType[];
  links: NodeLink[];
  /** Resolves to the message to show, or "" if it was saved. */
  onSave: (before: NodeDraft, after: NodeDraft) => Promise<string>;
  onDirtyChange: (dirty: boolean) => void;
  onOpenNode: (id: string) => void;
  onEditLink: (id: string) => void;
  onClose: () => void;
}

const toDraft = ({ data }: CanvasNode): NodeDraft => ({
  title: data.title,
  typeId: data.typeId ?? '',
  ...readDetails(data.details),
});

/** Shows and edits one node. Give it the node's id as key. */
export function NodePanel({ node, types, links, onSave, onDirtyChange, onOpenNode, onEditLink, onClose }: Props) {
  const saved = toDraft(node);
  // Only edited fields, so the others follow the node when it changes elsewhere.
  const [edits, setEdits] = useState<Partial<NodeDraft>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const draft = { ...saved, ...edits };
  // The chosen type may have been deleted in the meantime.
  if (!types.some((t) => t.id === draft.typeId)) draft.typeId = '';
  const dirty = (['title', 'typeId', ...detailFields] as const).some((field) => draft[field] !== saved[field]);

  useEffect(() => {
    onDirtyChange(dirty);
    if (!dirty) return;
    // Makes the browser ask before the tab is closed or reloaded.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const edit = (changes: Partial<NodeDraft>) => setEdits((all) => ({ ...all, ...changes }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const message = await onSave(saved, draft);
    setBusy(false);
    setError(message);
    if (!message) setEdits({});
  }

  const address = webAddress(draft.url);

  // React Flow ignores its keyboard shortcuts inside "nokey".
  return (
    <aside className="panel nokey" aria-label="Node details">
      <div className="panel-head">
        <h2>Details</h2>
        <button onClick={onClose}>Close</button>
      </div>

      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Title
            <input required maxLength={200} value={draft.title} onChange={(e) => edit({ title: e.target.value })} />
          </label>
          <label>
            Type
            <select value={draft.typeId} onChange={(e) => edit({ typeId: e.target.value })}>
              <option value="">No type</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <textarea value={draft.description} onChange={(e) => edit({ description: e.target.value })} />
          </label>
          <label>
            Date
            <input type="date" value={draft.date} onChange={(e) => edit({ date: e.target.value })} />
          </label>
          <div>
            <label>
              URL
              <input inputMode="url" value={draft.url} onChange={(e) => edit({ url: e.target.value })} />
            </label>
            {address && (
              <a href={address} target="_blank" rel="noopener noreferrer">
                Open link
              </a>
            )}
            {draft.url.trim() && !address && <small>Start with https:// to open it as a link.</small>}
          </div>
          <label>
            Phone
            <input type="tel" value={draft.phone} onChange={(e) => edit({ phone: e.target.value })} />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={!dirty}>
            Save
          </button>
        </fieldset>
      </form>

      <h3>Links</h3>
      {links.length === 0 && <small>No links yet. Drag from a dot on this node to another node.</small>}
      <ul className="rows">
        {links.map((link) => (
          <li key={link.id}>
            <span className="row-text">
              <small>{link.outgoing ? 'To' : 'From'}</small>
              <button className="link" onClick={() => onOpenNode(link.otherId)}>
                {link.otherTitle}
              </button>
              {link.label && <small>{link.label}</small>}
            </span>
            <button aria-label={`Edit label of the link with ${link.otherTitle}`} onClick={() => onEditLink(link.id)}>
              {link.label ? 'Edit label' : 'Add label'}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
