import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type NodeChangeset,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import '@xyflow/react/dist/style.css';

import * as api from '../api/client';
import { applyDetails } from '../panel/details';
import { NodePanel, type NodeDraft, type NodeLink } from '../panel/NodePanel';
import { TypesDialog } from '../types/TypesDialog';
import { AddNodeForm } from './AddNodeForm';
import { Dialog } from './Dialog';
import { bends } from './edgeGeometry';
import { LinkDialog } from './LinkDialog';
import { BendsContext, edgeTypes } from './OrbitEdge';
import { nodeTypes, TypesContext, type CanvasNode } from './OrbitNode';
import { PositionSaver } from './positionSaver';

const toNodeData = (n: api.ApiNode): CanvasNode['data'] => ({ title: n.title, typeId: n.type_id, details: n.data });

const toCanvasNode = (n: api.ApiNode): CanvasNode => ({
  id: n.id,
  type: 'orbit',
  position: { x: n.x, y: n.y },
  data: toNodeData(n),
});

const toCanvasEdge = (e: api.ApiEdge): Edge => ({
  id: e.id,
  type: 'orbit',
  source: e.source_id,
  target: e.target_id,
  label: e.label,
  markerEnd: { type: MarkerType.ArrowClosed, width: 28, height: 28, color: '#5c6b85' },
});

const isStatus = (error: unknown, status: number) => error instanceof api.ApiError && error.status === status;

/** Something that is already gone counts as deleted. */
async function deleteIfExists(request: Promise<void>) {
  try {
    await request;
  } catch (error) {
    if (!isStatus(error, 404)) throw error;
  }
}

const sortByName = (types: api.NodeType[]) => types.sort((a, b) => a.name.localeCompare(b.name));

interface Props {
  user: api.User;
  onSessionEnd: (notice?: string) => void;
}

export function Canvas({ user, onSessionEnd }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [types, setTypes] = useState<api.NodeType[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  // A new link has no id yet.
  const [link, setLink] = useState<{ id?: string; source: string; target: string; label: string }>();
  const [showTypes, setShowTypes] = useState(false);
  const [confirm, setConfirm] = useState<{ nodes: CanvasNode[]; answer: (yes: boolean) => void }>();
  const [discard, setDiscard] = useState<{ next: () => void }>();
  const { screenToFlowPosition, flowToScreenPosition, setCenter, getZoom, getNode, deleteElements } = useReactFlow<
    CanvasNode,
    Edge
  >();
  const flowRef = useRef<HTMLDivElement>(null);
  const panelDirty = useRef(false);
  const setPanelDirty = useCallback((dirty: boolean) => {
    panelDirty.current = dirty;
  }, []);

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
        // The login screen would drop the text that was typed in the panel.
        if (panelDirty.current) return 'Your session has ended. Copy your unsaved changes, then log out and in again.';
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
      const [apiTypes, apiNodes, apiEdges] = await Promise.all([
        api.listNodeTypes(),
        api.listNodes(),
        api.listEdges(),
      ]);
      if (!mounted.current) return;
      for (const n of apiNodes) saver.track(n.id, { x: n.x, y: n.y });
      setTypes(sortByName(apiTypes));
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

  /** Centers a node that is not completely inside the visible canvas. */
  const showNode = useCallback(
    (position: { x: number; y: number }, width = 160, height = 60) => {
      const box = flowRef.current!.getBoundingClientRect();
      const start = flowToScreenPosition(position);
      const end = flowToScreenPosition({ x: position.x + width, y: position.y + height });
      if (start.x >= box.left && start.y >= box.top && end.x <= box.right && end.y <= box.bottom) return;
      void setCenter(position.x + width / 2, position.y + height / 2, { zoom: getZoom(), duration: 300 });
    },
    [flowToScreenPosition, getZoom, setCenter],
  );

  // The panel makes the canvas narrower, which can hide the node.
  useEffect(() => {
    const node = openId && getNode(openId);
    if (node) showNode(node.position, node.measured?.width, node.measured?.height);
  }, [getNode, openId, showNode]);

  /** Runs next, but asks first if the panel has unsaved changes. */
  function leavePanel(next: () => void) {
    if (panelDirty.current) setDiscard({ next });
    else next();
  }

  function openNode(id: string) {
    if (id !== openId) leavePanel(() => setOpenId(id));
  }

  /** Opens a node from the panel and selects it, as a click on it would. */
  function openLinkedNode(id: string) {
    leavePanel(() => {
      setOpenId(id);
      setNodes((all) => all.map((n) => (Boolean(n.selected) === (n.id === id) ? n : { ...n, selected: n.id === id })));
      setEdges((all) => all.map((e) => (e.selected ? { ...e, selected: false } : e)));
    });
  }

  function openWithEnter(event: KeyboardEvent) {
    const id = (event.target as HTMLElement).classList.contains('react-flow__node')
      ? (event.target as HTMLElement).dataset.id
      : undefined;
    if (event.key === 'Enter' && id) openNode(id);
  }

  async function addNode(title: string, typeId: string | null, linkFrom: string) {
    const parent = nodes.find((n) => n.id === linkFrom);
    const box = flowRef.current!.getBoundingClientRect();
    const position = parent
      ? { x: parent.position.x + (parent.measured?.width ?? 160) + 100, y: parent.position.y }
      : screenToFlowPosition({ x: box.left + box.width / 2 - 80, y: box.top + box.height / 2 - 30 });
    // Do not put it on top of another node.
    while (nodes.some((n) => Math.abs(n.position.x - position.x) < 120 && Math.abs(n.position.y - position.y) < 70)) {
      position.y += 80;
    }

    let node: api.ApiNode;
    try {
      node = await api.createNode({ type_id: typeId, title, ...position });
    } catch (cause) {
      setError(describe('The node was not added', cause));
      return false;
    }
    saver.track(node.id, { x: node.x, y: node.y });
    setNodes((all) => [...all, toCanvasNode(node)]);
    setError(parent ? await createLink(parent.id, node.id, '', 'The node was added, but its link was not') : '');
    showNode(position);
    return true;
  }

  async function createLink(source: string, target: string, label: string, failure = 'The link was not added') {
    try {
      const edge = await api.createEdge({ source_id: source, target_id: target, label });
      setEdges((all) => [...all, toCanvasEdge(edge)]);
      return '';
    } catch (cause) {
      return describe(failure, cause);
    }
  }

  async function saveLabel(id: string, label: string) {
    try {
      const edge = await api.updateEdge(id, label);
      setEdges((all) => all.map((e) => (e.id === id ? { ...e, label: edge.label } : e)));
      return '';
    } catch (cause) {
      return describe('The label was not saved', cause);
    }
  }

  async function saveNode(id: string, before: NodeDraft, after: NodeDraft) {
    try {
      // The API replaces data as a whole, so start from what is stored now.
      const stored = await api.getNode(id);
      const node = await api.updateNode(id, {
        title: after.title === before.title ? undefined : after.title,
        type_id: after.typeId === before.typeId ? undefined : after.typeId || null,
        data: applyDetails(stored.data, before, after),
      });
      // Not the position: the node may have been moved in the meantime.
      setNodes((all) => all.map((n) => (n.id === id ? { ...n, data: toNodeData(node) } : n)));
      return '';
    } catch (cause) {
      return describe('Your changes were not saved', cause);
    }
  }

  async function saveType(input: api.NodeTypeInput, id?: string) {
    try {
      const type = await (id ? api.updateNodeType(id, input) : api.createNodeType(input));
      setTypes((all) => sortByName([...all.filter((t) => t.id !== type.id), type]));
      return '';
    } catch (cause) {
      return describe('The type was not saved', cause);
    }
  }

  async function deleteType(id: string) {
    try {
      await deleteIfExists(api.deleteNodeType(id));
      setTypes((all) => all.filter((t) => t.id !== id));
      setNodes((all) => all.map((n) => (n.data.typeId === id ? { ...n, data: { ...n.data, typeId: null } } : n)));
      return '';
    } catch (cause) {
      return describe('The type was not deleted', cause);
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

  const edgeBends = useMemo(() => bends(edges), [edges]);
  const openedNode = nodes.find((n) => n.id === openId);
  const titleOf = (id: string) => nodes.find((n) => n.id === id)?.data.title ?? '';
  const selected = { nodes: nodes.filter((n) => n.selected), edges: edges.filter((e) => e.selected) };
  const nothingSelected = selected.nodes.length + selected.edges.length === 0;
  const dialogOpen = Boolean(link || showTypes || confirm || discard);

  const editLink = (id: string) => {
    const edge = edges.find((e) => e.id === id);
    if (edge) setLink({ id, source: edge.source, target: edge.target, label: String(edge.label ?? '') });
  };

  const linksOf = (id: string): NodeLink[] =>
    edges
      .filter((e) => e.source === id || e.target === id)
      .map((e) => {
        const otherId = e.source === id ? e.target : e.source;
        return {
          id: e.id,
          label: String(e.label ?? ''),
          outgoing: e.source === id,
          otherId,
          otherTitle: titleOf(otherId),
        };
      });

  return (
    <div className="app">
      <header>
        <h1>Orbit</h1>
        {loadState === 'ready' && (
          <>
            <AddNodeForm
              types={types}
              nodes={nodes
                .map((n) => ({ id: n.id, title: n.data.title }))
                .sort((a, b) => a.title.localeCompare(b.title))}
              selectedId={selected.nodes.length === 1 ? selected.nodes[0]!.id : ''}
              onAdd={addNode}
            />
            <button onClick={() => setShowTypes(true)}>Types</button>
            <button disabled={nothingSelected} onClick={() => void deleteElements(selected)}>
              Delete selected
            </button>
          </>
        )}
        <span className="user">{user.email}</span>
        <button onClick={() => leavePanel(() => {
              setOpenId('');
              void logOut();
            })}>Log out</button>
      </header>

      {error && (
        <div className="banner" role="alert">
          <span>{error}</span>
          <button onClick={loadState === 'failed' ? () => void load() : () => setError('')}>
            {loadState === 'failed' ? 'Try again' : 'Dismiss'}
          </button>
        </div>
      )}

      <div className="workspace">
        <div className="flow" ref={flowRef} onKeyDown={openWithEnter}>
          {loadState === 'loading' && <p className="hint">Loading…</p>}
          {loadState === 'ready' && nodes.length === 0 && <p className="hint">Add your first node above.</p>}
          {loadState === 'ready' && (
            <TypesContext value={types}>
              <BendsContext value={edgeBends}>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onNodesChange={handleNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeClick={(event, node) => {
                    // Not when starting a link or selecting several nodes.
                    const onDot = (event.target as HTMLElement).closest('.react-flow__handle');
                    if (!onDot && !event.shiftKey && !event.ctrlKey && !event.metaKey) openNode(node.id);
                  }}
                  onEdgeDoubleClick={(_event, edge) => editLink(edge.id)}
                  connectionMode={ConnectionMode.Loose}
                  onConnect={({ source, target }) => setLink({ source, target, label: '' })}
                  onConnectEnd={(event, connection) => {
                    if (connection.isValid || !connection.fromNode) return;
                    // Not dropped on a dot, but anywhere on a node is fine too.
                    const point = 'changedTouches' in event ? event.changedTouches[0]! : event;
                    const target = document
                      .elementFromPoint(point.clientX, point.clientY)
                      ?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
                    const source = connection.fromNode.id;
                    if (target && target !== source) setLink({ source, target, label: '' });
                  }}
                  isValidConnection={({ source, target }) => source !== target}
                  connectionRadius={40}
                  onBeforeDelete={deleteOnServer}
                  deleteKeyCode={dialogOpen ? null : ['Delete', 'Backspace']}
                  fitView
                  fitViewOptions={{ maxZoom: 1 }}
                  forceColorMode="light"
                >
                  <Background gap={24} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </BendsContext>
            </TypesContext>
          )}
        </div>

        {openedNode && (
          <NodePanel
            key={openedNode.id}
            node={openedNode}
            types={types}
            links={linksOf(openedNode.id)}
            onSave={(before, after) => saveNode(openedNode.id, before, after)}
            onDirtyChange={setPanelDirty}
            onOpenNode={openLinkedNode}
            onEditLink={editLink}
            onClose={() => leavePanel(() => setOpenId(''))}
          />
        )}
      </div>

      {link && (
        <LinkDialog
          isNew={!link.id}
          from={titleOf(link.source)}
          to={titleOf(link.target)}
          label={link.label}
          onSave={(label) => (link.id ? saveLabel(link.id, label) : createLink(link.source, link.target, label))}
          onClose={() => setLink(undefined)}
        />
      )}

      {showTypes && (
        <TypesDialog
          types={types}
          countNodes={(id) => nodes.filter((n) => n.data.typeId === id).length}
          onSave={saveType}
          onDelete={deleteType}
          onClose={() => setShowTypes(false)}
        />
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

      {discard && (
        <Dialog
          title="Discard your changes?"
          action="Discard changes"
          cancel="Keep editing"
          danger
          onSubmit={() => {
            setPanelDirty(false);
            setDiscard(undefined);
            discard.next();
          }}
          onCancel={() => setDiscard(undefined)}
        >
          <p>The changes in the details panel are not saved.</p>
        </Dialog>
      )}
    </div>
  );
}
