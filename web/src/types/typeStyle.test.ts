import { expect, test } from 'vitest';

import { textColorOn } from './typeStyle';

test.each([
  ['#ffffff', '#16243d'],
  ['#ffe48f', '#16243d'],
  ['#000000', '#ffffff'],
  ['#0f5e57', '#ffffff'],
  ['#b8336a', '#ffffff'],
])('text on %s is %s', (background, text) => {
  expect(textColorOn(background)).toBe(text);
});
