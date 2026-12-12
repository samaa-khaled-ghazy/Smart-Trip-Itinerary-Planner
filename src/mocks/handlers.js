/**
 * Mock Service Worker request handlers — a tiny fake "sync server".
 *
 * - Keeps its own copy of every entity (persisted in localStorage so it
 *   survives reloads, like a real remote database would).
 * - Optimistic-concurrency control: every write carries the `baseVersion` the
 *   client edited from. If the server already holds a newer version, it
 *   answers 409 Conflict with its copy so the UI can show ConflictModal.
 * - Configurable latency + toggleable HTTP 500 / 409 failures (see DevPanel).
 */
import { http, HttpResponse, delay } from 'msw';
import { sameContent } from '../utils/helpers.js';

const DB_KEY = 'stp:mock-server-db';
const CONFIG_KEY = 'stp:mock-config';

/* --------------------------------------------------------------- config -- */

export const FAIL_MODES = {
  none: 'No failures',
  '500-once': 'HTTP 500 on next write',
  '500-always': 'HTTP 500 on every write',
  '409-once': 'HTTP 409 conflict on next write',
  random: 'Random HTTP 500 (25%)',
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

const config = readJson(CONFIG_KEY, { latency: 600, failMode: 'none' });
const listeners = new Set();

export const getMockConfig = () => ({ ...config });

export function setMockConfig(patch) {
  Object.assign(config, patch);
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    /* ignore */
  }
  listeners.forEach((fn) => fn(getMockConfig()));
}

export function subscribeMockConfig(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ------------------------------------------------------------- database -- */

const emptyDb = () => ({ trip: null, column: {}, activity: {} });
let db = readJson(DB_KEY, emptyDb());

function persistDb() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    /* quota exceeded — keep in memory only */
  }
}

export function resetMockServer() {
  db = emptyDb();
  persistDb();
}

const getServer = (entity, id) => (entity === 'trip' ? db.trip : db[entity][id]);
function putServer(entity, id, value) {
  if (entity === 'trip') db.trip = value;
  else db[entity][id] = value;
  persistDb();
}

/** Mimics a teammate editing the same record from another device. */
export function simulateRemoteEdit(entity, localCopy) {
  const existing = getServer(entity, localCopy.id);
  const base = existing ?? localCopy;
  const now = new Date(Date.now() + 1000).toISOString();
  let edited;
  if (entity === 'activity') {
    edited = {
      ...base,
      title: `${base.title.replace(/ \(edited by Sara\)$/, '')} (edited by Sara)`,
      cost: Math.round((Number(base.cost) + 250) * 100) / 100,
      duration: Number(base.duration) + 30,
    };
  } else if (entity === 'column') {
    edited = { ...base, title: `${base.title} ✎` };
  } else {
    edited = { ...base, name: `${base.name} (shared)` };
  }
  edited = {
    ...edited,
    version: (existing?.version ?? localCopy.version) + 1,
    lastModifiedAt: now,
  };
  putServer(entity, localCopy.id, edited);
  return edited;
}

/* -------------------------------------------------------------- helpers -- */

function shouldFail500() {
  if (config.failMode === '500-always') return true;
  if (config.failMode === 'random') return Math.random() < 0.25;
  if (config.failMode === '500-once') {
    setMockConfig({ failMode: 'none' });
    return true;
  }
  return false;
}

function shouldForce409() {
  if (config.failMode !== '409-once') return false;
  setMockConfig({ failMode: 'none' });
  return true;
}

async function handlePut(entity, id, request) {
  await delay(config.latency);
  const { entity: incoming, baseVersion } = await request.json();

  if (shouldFail500()) {
    return HttpResponse.json({ message: 'Internal server error (simulated)' }, { status: 500 });
  }

  // Forced conflict: pretend a teammate edited this record a moment ago.
  if (shouldForce409()) {
    const server = simulateRemoteEdit(entity, { ...incoming, version: baseVersion });
    return HttpResponse.json({ message: 'Version conflict (simulated)', server }, { status: 409 });
  }

  const existing = getServer(entity, id);
  // Idempotent replay: the client re-sent a write we already stored (e.g. the
  // tab reloaded before our 200 arrived). Same content -> acknowledge it.
  if (existing && existing.version !== baseVersion && sameContent(existing, incoming)) {
    return HttpResponse.json(existing, { status: 200 });
  }
  if (existing && existing.version !== baseVersion) {
    return HttpResponse.json(
      {
        message: `Version mismatch: you edited v${baseVersion}, server has v${existing.version}`,
        server: existing,
      },
      { status: 409 },
    );
  }

  const saved = {
    ...incoming,
    version: (existing?.version ?? baseVersion) + 1,
    lastModifiedAt: incoming.lastModifiedAt ?? new Date().toISOString(),
  };
  putServer(entity, id, saved);
  return HttpResponse.json(saved, { status: 200 });
}

async function handleDelete(entity, id) {
  await delay(config.latency);
  if (shouldFail500()) {
    return HttpResponse.json({ message: 'Internal server error (simulated)' }, { status: 500 });
  }
  delete db[entity][id];
  persistDb();
  return new HttpResponse(null, { status: 204 });
}

/* ------------------------------------------------------------- handlers -- */

export const handlers = [
  http.get('/api/sync', async () => {
    await delay(Math.min(config.latency, 400));
    return HttpResponse.json({
      trip: db.trip,
      columns: db.column,
      activities: db.activity,
      serverTime: new Date().toISOString(),
    });
  }),

  http.put('/api/trip', ({ request }) => handlePut('trip', 'trip', request)),
  http.put('/api/columns/:id', ({ params, request }) => handlePut('column', params.id, request)),
  http.delete('/api/columns/:id', ({ params }) => handleDelete('column', params.id)),
  http.put('/api/activities/:id', ({ params, request }) =>
    handlePut('activity', params.id, request),
  ),
  http.delete('/api/activities/:id', ({ params }) => handleDelete('activity', params.id)),
];
