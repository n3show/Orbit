import { useState, type FormEvent } from 'react';

import type { NodeType } from '../api/client';
import { typeNames } from './OrbitNode';

interface Props {
  /** Resolves to false if the node was not saved. */
  onAdd: (type: NodeType, title: string) => Promise<boolean>;
}

export function AddNodeForm({ onAdd }: Props) {
  const [type, setType] = useState<NodeType>('note');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    if (await onAdd(type, title)) setTitle('');
    setBusy(false);
  }

  return (
    <form className="add-node" onSubmit={submit}>
      <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as NodeType)}>
        {Object.entries(typeNames).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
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
      <button className="primary" disabled={busy}>
        Add
      </button>
    </form>
  );
}
