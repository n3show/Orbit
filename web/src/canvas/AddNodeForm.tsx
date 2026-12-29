import { useState, type FormEvent } from 'react';

import type { NodeType } from '../api/client';

interface Props {
  types: NodeType[];
  nodes: { id: string; title: string }[];
  /** The selected node, or "". It is the default for "Link to". */
  selectedId: string;
  /** Resolves to false if the node was not saved. */
  onAdd: (title: string, typeId: string | null, linkFrom: string) => Promise<boolean>;
}

export function AddNodeForm({ types, nodes, selectedId, onAdd }: Props) {
  const [typeId, setTypeId] = useState('');
  const [title, setTitle] = useState('');
  // The user's own choice. It is dropped when another node is selected.
  const [choice, setChoice] = useState<{ selectedId: string; linkTo: string }>();
  const [busy, setBusy] = useState(false);

  const type = types.some((t) => t.id === typeId) ? typeId : '';
  const wanted = choice?.selectedId === selectedId ? choice.linkTo : selectedId;
  const linkTo = nodes.some((n) => n.id === wanted) ? wanted : '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    if (await onAdd(title, type || null, linkTo)) setTitle('');
    setBusy(false);
  }

  return (
    <form className="add-node" onSubmit={submit}>
      <select aria-label="Type" value={type} onChange={(e) => setTypeId(e.target.value)}>
        <option value="">No type</option>
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <input
        aria-label="Title"
        placeholder="Title"
        required
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select
        aria-label="Link to"
        value={linkTo}
        onChange={(e) => setChoice({ selectedId, linkTo: e.target.value })}
      >
        <option value="">No link</option>
        {nodes.map((n) => (
          <option key={n.id} value={n.id}>
            Link to {n.title}
          </option>
        ))}
      </select>
      <button className="primary" disabled={busy}>
        Add
      </button>
    </form>
  );
}
