import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';

import type { NodeType } from '../api/client';

export type CanvasNode = Node<{ title: string }, NodeType>;

export const typeNames: Record<NodeType, string> = {
  person: 'Person',
  note: 'Note',
  job: 'Job',
  category: 'Category',
};

function OrbitNode({ type, data }: NodeProps<CanvasNode>) {
  return (
    <div className={`node node-${type}`} title={data.title}>
      <Handle type="target" position={Position.Left} />
      {type === 'person' && (
        <span className="avatar" aria-hidden="true">
          {[...data.title][0]?.toUpperCase()}
        </span>
      )}
      <div className="node-text">
        <span className="node-type">{typeNames[type]}</span>
        <span className="node-title">{data.title}</span>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export const nodeTypes = { person: OrbitNode, note: OrbitNode, job: OrbitNode, category: OrbitNode };
