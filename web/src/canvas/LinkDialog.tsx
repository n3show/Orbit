import { useState } from 'react';

import { Dialog } from './Dialog';

interface Props {
  isNew: boolean;
  from: string;
  to: string;
  label: string;
  /** Resolves to the message to show, or "" if it was saved. */
  onSave: (label: string) => Promise<string>;
  onClose: () => void;
}

export function LinkDialog({ isNew, from, to, label: savedLabel, onSave, onClose }: Props) {
  const [label, setLabel] = useState(savedLabel);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const message = await onSave(label);
    setBusy(false);
    setError(message);
    if (!message) onClose();
  }

  return (
    <Dialog
      title={isNew ? 'Add a link' : 'Edit link'}
      action={isNew ? 'Add link' : 'Save label'}
      busy={busy}
      onSubmit={() => void save()}
      onCancel={onClose}
    >
      <p>
        From <b>{from}</b> to <b>{to}</b>
      </p>
      <label>
        Label (optional)
        <input autoFocus maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
