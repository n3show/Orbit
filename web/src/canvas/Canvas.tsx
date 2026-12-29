import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeChangeset,
} from '@xyflow/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';

import * as api from '../api/client';
import { AddNodeForm } from './AddNodeForm';
import { Dialog } from './Dialog';
import { nodeTypes, type CanvasNode } from './OrbitNode';
import { PositionSaver } from './positionSaver';

const toCanvasNode = (n: api.ApiNode): CanvasNode => ({
  id: n.id,
  type: n.type,
  position: { x: n.x, y: n.y },
  data: { title: n.title },
});

const toCanvasEdge = (e: api.ApiEdge): Edge => ({
  id: e.id,
  source: e.source_id,
  target: e.target_id,
  label: e.label,
  markerEnd: { type: MarkerType.ArrowClosed, width: 22, height: 22, color: '#5c6b85' },
});

const isStatus = (error: unknown, status: number) => error instanceof api.ApiError && error.status === status;

/** A node or edge that is already gone counts as deleted. */
async function deleteIfExists(request: Promise<void>) {
  try {
    await request;
  } catch (error) {
    if (!isStatus(error, 404)) throw error;
  }
}

interface Props {
  user: api.User;
  onSessionEnd: (notice?: string) => void;
}

export function Canvas({ user, onSessionEnd }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [error, setError] = useState('');
  const [link, setLink] = useState<{ source: string; target: string; label: string; error: string; busy: boolean }>();
  const [confirm, setConfirm] = useState<{ nodes: CanvasNode[]; answer: (yes: boolean) => void }>();
  const { screenToFlowPosition, deleteElements } = useReactFlow<CanvasNode, Edge>();
  const flowRef = useRef<HTMLDivElement>(null);

  // Answers that arrive after logout must not affect the next session.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Returns the message to show, or "" if the session ended. */
  const describe = useCallback(
    (action: string, cause: unknown) => {
      if (!mounted.current) return '';
      if (isStatus(cause, 401)) {
        onSessionEnd('Your session has ended. Log in again.');
        return '';
      }
      return `${action}: ${(cause as Error).message}.`;
    },
    [onSessionEnd],
  );

  const [saver] = useState(
    () =>
      new PositionSaver(api.moveNode, (id, saved, cause) => {
        setNodes((all) => all.map((n) => (n.id === id ? { ...n, position: saved } : n)));
        setError(describe('The node was moved back because its position was not saved', cause));
      }),
  );

  const load = useCallback(async () => {
    setLoadState('loading');
    setError('');
    try {
      const [apiNodes, apiEdges] = await Promise.all([api.listNodes(), api.listEdges()]);
      if (!mounted.current) return;
      for (const n of apiNodes) saver.track(n.id, { x: n.x, y: n.y });
      setNodes(apiNodes.map(toCanvasNode));
      setEdges(apiEdges.map(toCanvasEdge));
      setLoadState('ready');
    } catch (cause) {
      setError(describe('Your canvas was not loaded', cause));
      setLoadState('failed');
    }
  }, [describe, saver, setEdges, setNodes]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleNodesChange(changes: NodeChangeset<CanvasNode>) {
    onNodesChange(changes);
    for (const change of changes) {
      // The end of a drag, or a move with the arrow keys.
      if (change.type === 'position' && change.dragging === false && change.position) {
        void saver.move(change.id, { x: change.position.x, y: change.position.y });
      }
    }
  }

  async function addNode(type: api.NodeType, title: string) {
    const box = flowRef.current!.getBoundingClientRect();
    const position = screenToFlowPosition({ x: box.left + box.width / 2 - 80, y: box.top + box.height / 2 - 30 });
    // Do not put it exactly on top of another node.
    while (nodes.some((n) => Math.abs(n.position.x - position.x) < 20 && Math.abs(n.position.y - position.y) < 20)) {
      position.x += 30;
      position.y += 30;
    }
    try {
      const node = await api.createNode({ type, title, ...position });
      saver.track(node.id, { x: node.x, y: node.y });
      setNodes((all) => [...all, toCanvasNode(node)]);
      setError('');
      return true;
    } catch (cause) {
      setError(describe('The node was not added', cause));
      return false;
    }
  }

  async function addLink() {
    if (!link) return;
    setLink({ ...link, busy: true, error: '' });
    try {
      const edge = await api.createEdge({ source_id: link.source, target_id: link.target, label: link.label });
      setEdges((all) => [...all, toCanvasEdge(edge)]);
      setLink(undefined);
    } catch (cause) {
      setLink({ ...link, busy: false, error: describe('The link was not added', cause) });
    }
  }

  /**
   * React Flow calls this before it deletes the selection, together with the
   * links of the selected nodes. It removes only what this returns, so whatever
   * the API did not delete stays on the canvas.
   */
  async function deleteOnServer(selection: { nodes: CanvasNode[]; edges: Edge[] }) {
    if (selection.nodes.length > 0) {
      const yes = await new Promise<boolean>((answer) => setConfirm({ nodes: selection.nodes, answer }));
      setConfirm(undefined);
      if (!yes) return false;
    }

    let failure = '';
    const succeeded = async (request: Promise<void>) => {
      try {
        await deleteIfExists(request);
        return true;
      } catch (cause) {
        failure = describe('Not everything was deleted', cause);
        return false;
      }
    };

    const deleted = new Set<string>();
    await Promise.all(
      selection.nodes.map(async (n) => {
        if (await succeeded(api.deleteNode(n.id))) {
          deleted.add(n.id);
          saver.forget(n.id);
        }
      }),
    );
    await Promise.all(
      selection.edges.map(async (e) => {
        // The API deletes the links of a deleted node itself.
        const gone = deleted.has(e.source) || deleted.has(e.target);
        if (gone || (e.selected && (await succeeded(api.deleteEdge(e.id))))) deleted.add(e.id);
      }),
    );
    setError(failure);
    return {
      nodes: selection.nodes.filter((n) => deleted.has(n.id)),
      edges: selection.edges.filter((e) => deleted.has(e.id)),
    };
  }

  async function logOut() {
    try {
      await api.logout();
      onSessionEnd();
    } catch (cause) {
      setError(describe('You are still logged in', cause));
    }
  }

  const titleOf = (id: string) => nodes.find((n) => n.id === id)?.data.title ?? '';
  const selected = { nodes: nodes.filter((n) => n.selected), edges: edges.filter((e) => e.selected) };
  const nothingSelected = selected.nodes.length + selected.edges.length === 0;

  return (
    <div className="app">
      <header>
        <h1>Orbit</h1>
        {loadState === 'ready' && (
          <>
            <AddNodeForm onAdd={addNode} />
            <button disabled={nothingSelected} onClick={() => void deleteElements(selected)}>
              Delete selected
            </button>
          </>
        )}
        <span className="user">{user.email}</span>
        <button onClick={() => void logOut()}>Log out</button>
      </header>

      {error && (
        <div className="banner" role="alert">
          <span>{error}</span>
          <button onClick={loadState === 'failed' ? () => void load() : () => setError('')}>
            {loadState === 'failed' ? 'Try again' : 'Dismiss'}
          </button>
        </div>
      )}

      <div className="flow" ref={flowRef}>
        {loadState === 'loading' && <p className="hint">Loading…</p>}
        {loadState === 'ready' && nodes.length === 0 && (
          <p className="hint">Add your first person, note, job or category above.</p>
        )}
        {loadState === 'ready' && (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={({ source, target }: Connection) =>
              setLink({ source, target, label: '', error: '', busy: false })
            }
            isValidConnection={({ source, target }) => source !== target}
            connectionRadius={40}
            onBeforeDelete={deleteOnServer}
            deleteKeyCode={link || confirm ? null : ['Delete', 'Backspace']}
            fitView
            fitViewOptions={{ maxZoom: 1 }}
            forceColorMode="light"
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>

      {link && (
        <Dialog
          title="Add a link"
          action="Add link"
          busy={link.busy}
          onSubmit={() => void addLink()}
          onCancel={() => setLink(undefined)}
        >
          <p>
            From <b>{titleOf(link.source)}</b> to <b>{titleOf(link.target)}</b>
          </p>
          <label>
            Label (optional)
            <input
              autoFocus
              maxLength={200}
              value={link.label}
              onChange={(e) => setLink({ ...link, label: e.target.value })}
            />
          </label>
          {link.error && (
            <p className="error" role="alert">
              {link.error}
            </p>
          )}
        </Dialog>
      )}

      {confirm && (
        <Dialog
          title={confirm.nodes.length === 1 ? 'Delete this node?' : `Delete ${confirm.nodes.length} nodes?`}
          action="Delete"
          danger
          onSubmit={() => confirm.answer(true)}
          onCancel={() => confirm.answer(false)}
        >
          {confirm.nodes.length === 1 && (
            <p>
              <b>{confirm.nodes[0]!.data.title}</b>
            </p>
          )}
          <p>All links to and from it are deleted too. This cannot be undone.</p>
        </Dialog>
      )}
    </div>
  );
}
