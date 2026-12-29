export type NodeType = 'person' | 'note' | 'job' | 'category';

export interface User {
  id: string;
  email: string;
}

export interface ApiNode {
  id: string;
  type: NodeType;
  title: string;
  data: Record<string, unknown>;
  x: number;
  y: number;
}

export interface ApiEdge {
  id: string;
  source_id: string;
  target_id: string;
  label: string;
}

/** A failed request. The status is 0 if there was no usable answer. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await response.text();
  } catch {
    throw new ApiError(0, 'cannot reach the server');
  }

  if (response.status === 204) return undefined as T;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // Not from the API: for example, the dev proxy answers 500 without JSON
    // when the API is not running.
    throw response.ok
      ? new ApiError(0, 'unexpected answer from the server')
      : new ApiError(response.status, `the server is not available (${response.status})`);
  }
  if (!response.ok) {
    const message = (json as { error?: unknown } | null)?.error;
    throw new ApiError(response.status, typeof message === 'string' ? message : `error ${response.status}`);
  }
  return json as T;
}

export const getMe = () => request<User>('GET', '/auth/me');
export const login = (email: string, password: string) => request<User>('POST', '/auth/login', { email, password });
export const register = (email: string, password: string) =>
  request<User>('POST', '/auth/register', { email, password });
export const logout = () => request<void>('POST', '/auth/logout');

export const listNodes = () => request<ApiNode[]>('GET', '/nodes');
export const createNode = (node: { type: NodeType; title: string; x: number; y: number }) =>
  request<ApiNode>('POST', '/nodes', node);
export const moveNode = (id: string, position: { x: number; y: number }) =>
  request<ApiNode>('PATCH', `/nodes/${id}`, { x: position.x, y: position.y });
export const deleteNode = (id: string) => request<void>('DELETE', `/nodes/${id}`);

export const listEdges = () => request<ApiEdge[]>('GET', '/edges');
export const createEdge = (edge: { source_id: string; target_id: string; label: string }) =>
  request<ApiEdge>('POST', '/edges', edge);
export const deleteEdge = (id: string) => request<void>('DELETE', `/edges/${id}`);
