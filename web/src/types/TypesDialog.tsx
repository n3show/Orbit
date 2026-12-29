import { useState } from 'react';

import * as api from '../api/client';
import { Dialog } from '../canvas/Dialog';
import { shapeNames, typeStyle } from './typeStyle';

type View =
  | { name: 'list' }
  | { name: 'edit'; id?: string; input: api.NodeTypeInput }
  | { name: 'delete'; type: api.NodeType };

interface Props {
  types: api.NodeType[];
  /** How many nodes have this type. */
  countNodes: (typeId: string) => number;
  /** These resolve to the message to show, or "" if it worked. */
  onSave: (input: api.NodeTypeInput, id?: string) => Promise<string>;
  onDelete: (id: string) => Promise<string>;
  onClose: () => void;
}

const newType: api.NodeTypeInput = { name: '', color: '#1f4fbf', shape: 'block' };

const nodeCount = (n: number) => (n === 1 ? '1 node' : `${n} nodes`);

export function TypesDialog({ types, countNodes, onSave, onDelete, onClose }: Props) {
  const [view, setView] = useState<View>({ name: 'list' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function show(next: View) {
    setView(next);
    setError('');
  }

  async function run(request: Promise<string>) {
    setBusy(true);
    const message = await request;
    setBusy(false);
    setError(message);
    if (!message) setView({ name: 'list' });
  }

  const alert = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );

  if (view.name === 'delete') {
    return (
      <Dialog
        key="delete"
        title={`Delete the type ${view.type.name}?`}
        action="Delete type"
        danger
        busy={busy}
        onSubmit={() => void run(onDelete(view.type.id))}
        onCancel={() => show({ name: 'list' })}
      >
        <p>{nodeCount(countNodes(view.type.id))} will stay on the canvas without a type.</p>
        {alert}
      </Dialog>
    );
  }

  if (view.name === 'edit') {
    const { id, input } = view;
    const change = (changes: Partial<api.NodeTypeInput>) => setView({ ...view, input: { ...input, ...changes } });
    return (
      <Dialog
        key="edit"
        title={id ? 'Edit type' : 'New type'}
        action="Save type"
        busy={busy}
        onSubmit={() => void run(onSave(input, id))}
        onCancel={() => show({ name: 'list' })}
      >
        <label>
          Name
          <input
            autoFocus
            required
            maxLength={50}
            value={input.name}
            onChange={(e) => change({ name: e.target.value })}
          />
        </label>
        <label>
          Color
          <input type="color" value={input.color} onChange={(e) => change({ color: e.target.value })} />
        </label>
        <fieldset className="shapes">
          <legend>Shape</legend>
          {api.shapes.map((shape) => (
            <label key={shape}>
              <input type="radio" name="shape" checked={input.shape === shape} onChange={() => change({ shape })} />
              <span {...typeStyle({ color: input.color, shape })}>{shapeNames[shape]}</span>
            </label>
          ))}
        </fieldset>
        {alert}
      </Dialog>
    );
  }

  return (
    <Dialog
      key="list"
      title="Node types"
      action="New type"
      cancel="Close"
      busy={busy}
      onSubmit={() => show({ name: 'edit', input: newType })}
      onCancel={onClose}
    >
      {types.length === 0 && <p>You have no types yet.</p>}
      <ul className="rows">
        {types.map((type) => {
          const count = countNodes(type.id);
          const { id, ...input } = type;
          return (
            <li key={id}>
              <span className="row-text">
                <span {...typeStyle(type)}>{type.name}</span>
              </span>
              <small>{nodeCount(count)}</small>
              <button
                type="button"
                disabled={busy}
                aria-label={`Edit ${type.name}`}
                onClick={() => show({ name: 'edit', id, input })}
              >
                Edit
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={`Delete ${type.name}`}
                onClick={() => (count > 0 ? show({ name: 'delete', type }) : void run(onDelete(id)))}
              >
                Delete
              </button>
            </li>
          );
        })}
      </ul>
      {alert}
    </Dialog>
  );
}
