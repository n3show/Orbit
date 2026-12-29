import { expect, test } from 'vitest';

import { bends, edgePath } from './edgeGeometry';

const box = (x: number) => ({ x, y: 0, width: 100, height: 40 });

test('a link starts at the source and ends at the target, before the dot on the facing side', () => {
  expect(edgePath(box(0), box(300), 0).path).toBe('M 100,20 C 196,20 196,20 292,20');
  expect(edgePath(box(300), box(0), 0).path).toBe('M 300,20 C 204,20 204,20 108,20');
});

test('the label moves with the bend', () => {
  expect(edgePath(box(0), box(300), 40)).toMatchObject({ labelX: 196, labelY: 50 });
});

test('links between the same nodes get different bends, others stay straight', () => {
  const result = bends([
    { id: '1', source: 'a', target: 'b' },
    { id: '2', source: 'b', target: 'a' },
    { id: '3', source: 'a', target: 'c' },
  ]);
  expect([...result]).toEqual([
    ['1', -30],
    ['2', 30],
    ['3', 0],
  ]);
});
