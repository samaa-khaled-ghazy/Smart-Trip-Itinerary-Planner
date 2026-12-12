/**
 * Thin fetch wrappers for the (MSW-mocked) trip API.
 *
 *   GET    /api/sync                -> { trip, columns, activities }  (server snapshot)
 *   PUT    /api/trip                -> body { entity, baseVersion }
 *   PUT    /api/columns/:id         -> body { entity, baseVersion }
 *   DELETE /api/columns/:id
 *   PUT    /api/activities/:id      -> body { entity, baseVersion }
 *   DELETE /api/activities/:id
 *
 * Errors are normalised into `ApiError` (server answered with non-2xx) and
 * `NetworkError` (offline, timeout, or the mock worker isn't running).
 */

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export class NetworkError extends Error {
  constructor(message = 'Network unavailable') {
    super(message);
    this.name = 'NetworkError';
  }
}

/** Dev toggle so offline mode can be demoed without DevTools. */
const network = { simulatedOffline: false };

export function setSimulatedOffline(value) {
  network.simulatedOffline = value;
  // Reuse the real browser event so the exact same reconnect listener fires.
  window.dispatchEvent(new Event(value ? 'offline' : 'online'));
}

export const isSimulatedOffline = () => network.simulatedOffline;

export function isOnline() {
  return !network.simulatedOffline && (typeof navigator === 'undefined' || navigator.onLine);
}

const TIMEOUT_MS = 10_000;

async function request(method, path, body) {
  if (!isOnline()) throw new NetworkError('You are offline');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    throw new NetworkError(err.name === 'AbortError' ? 'Request timed out' : err.message);
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return null;
  // Without the mock worker, Vite's SPA fallback returns index.html (200) —
  // treat any non-JSON answer as "backend unreachable" rather than success.
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  if (!isJson) throw new NetworkError('Sync server unavailable');
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const endpoint = (entity, id) =>
  entity === 'trip' ? '/api/trip' : `/api/${entity === 'column' ? 'columns' : 'activities'}/${id}`;

/** Sends one queued mutation. Returns the server's copy of the entity. */
export function pushMutation(mutation, entityValue, baseVersion) {
  const url = endpoint(mutation.entity, mutation.entityId);
  if (mutation.op === 'delete') return request('DELETE', url);
  return request('PUT', url, { entity: entityValue, baseVersion });
}

/** Pulls the latest server snapshot (used for Last-Write-Wins merges). */
export function fetchServerSnapshot() {
  return request('GET', '/api/sync');
}
