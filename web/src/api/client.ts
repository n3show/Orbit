export interface User {
  id: string;
  email: string;
}

export interface ApiNode {
  id: string;
  type_id: string | null;
  title: string;
  data: Record<string, unknown>;
  x: number;
  y: number;
}

export const shapes = ['pill', 'paper', 'block', 'dashed'] as const;
export type Shape = (typeof shapes)[number];

/** What the user chooses for a type. The color looks like #1f4fbf. */
export interface NodeTypeInput {
  name: string;
  color: string;
  shape: Shape;
}

export interface NodeType extends NodeTypeInput {
  id: string;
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
export const getNode = (id: string) => request<ApiNode>('GET', `/nodes/${id}`);
export const createNode = (node: { type_id: string | null; title: string; x: number; y: number }) =>
  request<ApiNode>('POST', '/nodes', node);
export const moveNode = (id: string, position: { x: number; y: number }) =>
  request<ApiNode>('PATCH', `/nodes/${id}`, { x: position.x, y: position.y });
export const updateNode = (id: string, changes: Partial<Pick<ApiNode, 'title' | 'type_id' | 'data'>>) =>
  request<ApiNode>('PATCH', `/nodes/${id}`, changes);
export const deleteNode = (id: string) => request<void>('DELETE', `/nodes/${id}`);

export const listNodeTypes = () => request<NodeType[]>('GET', '/node-types');
export const createNodeType = (type: NodeTypeInput) => request<NodeType>('POST', '/node-types', type);
export const updateNodeType = (id: string, type: NodeTypeInput) =>
  request<NodeType>('PATCH', `/node-types/${id}`, type);
export const deleteNodeType = (id: string) => request<void>('DELETE', `/node-types/${id}`);

export const listEdges = () => request<ApiEdge[]>('GET', '/edges');
export const createEdge = (edge: { source_id: string; target_id: string; label: string }) =>
  request<ApiEdge>('POST', '/edges', edge);
export const updateEdge = (id: string, label: string) => request<ApiEdge>('PATCH', `/edges/${id}`, { label });
export const deleteEdge = (id: string) => request<void>('DELETE', `/edges/${id}`);
