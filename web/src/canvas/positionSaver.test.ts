import { expect, test, vi } from 'vitest';

import { PositionSaver, type Position } from './positionSaver';

const at = (x: number): Position => ({ x, y: 0 });

/** A saver whose requests are answered by hand, in order. */
function setup() {
  const requests: { x: number; resolve: () => void; reject: (e: Error) => void }[] = [];
  const onFail = vi.fn();
  const saver = new PositionSaver(
    (_id, position) =>
      new Promise<void>((resolve, reject) => requests.push({ x: position.x, resolve, reject })),
    onFail,
  );
  saver.track('n', at(0));
  return { saver, requests, onFail, sent: () => requests.map((r) => r.x) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

test('saves a move once and ignores a click without a move', async () => {
  const { saver, requests, onFail, sent } = setup();
  saver.move('n', at(0));
  expect(sent()).toEqual([]);
  saver.move('n', at(1));
  requests[0]!.resolve();
  await settle();
  saver.move('n', at(1));
  expect(sent()).toEqual([1]);
  expect(onFail).not.toHaveBeenCalled();
});

test('moves during a save are sent afterwards, only the last one', async () => {
  const { saver, requests, sent } = setup();
  saver.move('n', at(1));
  saver.move('n', at(2));
  saver.move('n', at(3));
  expect(sent()).toEqual([1]);
  requests[0]!.resolve();
  await settle();
  expect(sent()).toEqual([1, 3]);
});

test('moving back during a save restores the position on the server too', async () => {
  const { saver, requests, sent } = setup();
  saver.move('n', at(1));
  saver.move('n', at(0));
  requests[0]!.resolve();
  await settle();
  expect(sent()).toEqual([1, 0]);
});

test('a failed save reports the last saved position, and the next move is saved', async () => {
  const { saver, requests, onFail, sent } = setup();
  const error = new Error('offline');
  saver.move('n', at(1));
  requests[0]!.reject(error);
  await settle();
  expect(onFail).toHaveBeenCalledExactlyOnceWith('n', at(0), error);
  saver.move('n', at(1));
  expect(sent()).toEqual([1, 1]);
});

test('a failure does not undo a newer move', async () => {
  const { saver, requests, onFail, sent } = setup();
  saver.move('n', at(1));
  saver.move('n', at(2));
  requests[0]!.reject(new Error('offline'));
  await settle();
  expect(onFail).not.toHaveBeenCalled();
  expect(sent()).toEqual([1, 2]);
});

test('a deleted node is not reported or saved again', async () => {
  const { saver, requests, onFail, sent } = setup();
  saver.move('n', at(1));
  saver.forget('n');
  requests[0]!.reject(new Error('node not found'));
  await settle();
  expect(onFail).not.toHaveBeenCalled();
  expect(sent()).toEqual([1]);
});
