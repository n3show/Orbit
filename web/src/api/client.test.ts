import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import * as api from './client';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function answer(status: number, body: string | null) {
  fetchMock.mockResolvedValueOnce(new Response(body, { status }));
}

const edge = { source_id: 'a', target_id: 'b', label: 'knows' };
const type = { name: 'Book', color: '#123456', shape: 'paper' as const };
const node = { type_id: null, title: 'Hi', x: 1.5, y: -2 };

test.each([
  ['getMe', () => api.getMe(), 'GET', '/auth/me', undefined],
  ['login', () => api.login('a@b.c', 'pw'), 'POST', '/auth/login', { email: 'a@b.c', password: 'pw' }],
  ['register', () => api.register('a@b.c', 'pw'), 'POST', '/auth/register', { email: 'a@b.c', password: 'pw' }],
  ['listNodes', () => api.listNodes(), 'GET', '/nodes', undefined],
  ['getNode', () => api.getNode('n1'), 'GET', '/nodes/n1', undefined],
  ['createNode', () => api.createNode(node), 'POST', '/nodes', node],
  ['moveNode', () => api.moveNode('n1', { x: 0, y: 7 }), 'PATCH', '/nodes/n1', { x: 0, y: 7 }],
  ['updateNode', () => api.updateNode('n1', { type_id: null }), 'PATCH', '/nodes/n1', { type_id: null }],
  ['listNodeTypes', () => api.listNodeTypes(), 'GET', '/node-types', undefined],
  ['createNodeType', () => api.createNodeType(type), 'POST', '/node-types', type],
  ['updateNodeType', () => api.updateNodeType('t1', type), 'PATCH', '/node-types/t1', type],
  ['listEdges', () => api.listEdges(), 'GET', '/edges', undefined],
  ['createEdge', () => api.createEdge(edge), 'POST', '/edges', edge],
  ['updateEdge', () => api.updateEdge('e1', ''), 'PATCH', '/edges/e1', { label: '' }],
])('%s sends the right request and returns the answer', async (_name, call, method, path, body) => {
  answer(200, '{"id":"x"}');
  await expect(call()).resolves.toEqual({ id: 'x' });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe(path);
  expect(init?.method).toBe(method);
  expect(init?.body).toBe(body && JSON.stringify(body));
  // The API rejects a body without this header.
  expect(init?.headers).toEqual(body && { 'Content-Type': 'application/json' });
});

test.each([
  ['logout', () => api.logout(), 'POST', '/auth/logout'],
  ['deleteNode', () => api.deleteNode('n1'), 'DELETE', '/nodes/n1'],
  ['deleteNodeType', () => api.deleteNodeType('t1'), 'DELETE', '/node-types/t1'],
  ['deleteEdge', () => api.deleteEdge('e1'), 'DELETE', '/edges/e1'],
])('%s accepts 204 without a body', async (_name, call, method, path) => {
  answer(204, null);
  await expect(call()).resolves.toBeUndefined();
  expect(fetchMock.mock.calls[0]![0]).toBe(path);
  expect(fetchMock.mock.calls[0]![1]?.method).toBe(method);
});

test.each([
  ['the message of the API', 401, '{"error":"not logged in"}', 401, 'not logged in'],
  ['JSON without a message', 400, '{}', 400, 'error 400'],
  ['the dev proxy without the API', 500, '', 500, 'the server is not available (500)'],
  ['HTML instead of JSON', 200, '<!doctype html>', 0, 'unexpected answer from the server'],
])('failure: %s', async (_name, status, body, wantStatus, wantMessage) => {
  answer(status, body);
  const error = await api.listNodes().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(api.ApiError);
  expect(error).toMatchObject({ status: wantStatus, message: wantMessage });
});

test('failure: no connection', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(api.listNodes()).rejects.toMatchObject({ status: 0, message: 'cannot reach the server' });
});
