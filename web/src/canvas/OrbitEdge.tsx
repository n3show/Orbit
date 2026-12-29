import { BaseEdge, useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react';
import { createContext, useContext } from 'react';

import { edgePath, type Box } from './edgeGeometry';

/** The bend of every link by its id. */
export const BendsContext = createContext<Map<string, number>>(new Map());

const boxOf = (node: InternalNode): Box => ({
  ...node.internals.positionAbsolute,
  width: node.measured.width ?? 0,
  height: node.measured.height ?? 0,
});

function OrbitEdge({ id, source, target, label, markerEnd }: EdgeProps) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const bend = useContext(BendsContext).get(id) ?? 0;
  if (!from || !to) return null;
  const { path, labelX, labelY } = edgePath(boxOf(from), boxOf(to), bend);
  return <BaseEdge id={id} path={path} labelX={labelX} labelY={labelY} label={label} markerEnd={markerEnd} />;
}

export const edgeTypes = { orbit: OrbitEdge };
