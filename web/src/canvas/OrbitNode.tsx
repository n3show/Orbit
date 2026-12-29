import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { createContext, useContext } from 'react';

import type { NodeType } from '../api/client';
import { typeStyle } from '../types/typeStyle';

export interface NodeData extends Record<string, unknown> {
  title: string;
  typeId: string | null;
  details: Record<string, unknown>; // nodes.data in the API
}

export type CanvasNode = Node<NodeData, 'orbit'>;

/** The user's types, so that all nodes change when a type changes. */
export const TypesContext = createContext<NodeType[]>([]);

function OrbitNode({ data }: NodeProps<CanvasNode>) {
  const type = useContext(TypesContext).find((t) => t.id === data.typeId);
  return (
    <div {...typeStyle(type)} title={data.title}>
      {/* Both dots are sources, so a link always starts where the drag starts. */}
      <Handle id="left" type="source" position={Position.Left} />
      {type?.shape === 'pill' && (
        <span className="avatar" aria-hidden="true">
          {[...data.title][0]?.toUpperCase()}
        </span>
      )}
      <div className="node-text">
        {type && <span className="node-type">{type.name}</span>}
        <span className="node-title">{data.title}</span>
      </div>
      <Handle id="right" type="source" position={Position.Right} />
    </div>
  );
}

export const nodeTypes = { orbit: OrbitNode };
