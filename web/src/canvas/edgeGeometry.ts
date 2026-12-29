export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Space for the dot at the target, so that it does not cover the arrow. */
const dotGap = 8;

/**
 * Draws a link from the side of the source that faces the target to the side of
 * the target that faces the source. bend moves the middle up or down.
 */
export function edgePath(source: Box, target: Box, bend: number) {
  const toRight = target.x + target.width / 2 >= source.x + source.width / 2;
  const sx = toRight ? source.x + source.width : source.x;
  const tx = toRight ? target.x - dotGap : target.x + target.width + dotGap;
  const sy = source.y + source.height / 2;
  const ty = target.y + target.height / 2;
  const reach = Math.max(40, Math.abs(tx - sx) / 2) * (toRight ? 1 : -1);
  return {
    path: `M ${sx},${sy} C ${sx + reach},${sy + bend} ${tx - reach},${ty + bend} ${tx},${ty}`,
    labelX: (sx + tx) / 2,
    // The middle of the curve moves by three quarters of the bend.
    labelY: (sy + ty) / 2 + bend * 0.75,
  };
}

/**
 * Gives links between the same two nodes, in either direction, different bends,
 * so that they are not drawn on top of each other.
 */
export function bends(edges: { id: string; source: string; target: string }[]): Map<string, number> {
  const groups = new Map<string, string[]>();
  for (const { id, source, target } of edges) {
    const key = source < target ? `${source} ${target}` : `${target} ${source}`;
    const group = groups.get(key);
    if (group) group.push(id);
    else groups.set(key, [id]);
  }
  const result = new Map<string, number>();
  for (const ids of groups.values()) {
    ids.forEach((id, i) => result.set(id, (i - (ids.length - 1) / 2) * 60));
  }
  return result;
}
