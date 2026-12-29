import type { CSSProperties } from 'react';

import type { NodeType, Shape } from '../api/client';

export const shapeNames: Record<Shape, string> = {
  pill: 'Rounded',
  paper: 'Paper',
  block: 'Block',
  dashed: 'Dashed',
};

const ink = '#16243d';

/** Brightness from 0 to 1 as defined by WCAG, for a color such as #1f4fbf. */
function luminance(color: string) {
  const channel = (start: number) => {
    const c = parseInt(color.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The text color, dark or white, that is easier to read on this color. */
export function textColorOn(color: string) {
  const background = luminance(color) + 0.05;
  return background / (luminance(ink) + 0.05) > 1.05 / background ? ink : '#ffffff';
}

/** The class and colors that draw a node of this type. */
export function typeStyle(type: Pick<NodeType, 'color' | 'shape'> | undefined) {
  if (!type) return { className: 'node node-untyped' };
  const style = { '--type-color': type.color, '--on-type-color': textColorOn(type.color) } as CSSProperties;
  return { className: `node node-${type.shape}`, style };
}
