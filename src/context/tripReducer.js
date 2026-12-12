/**
 * tripReducer — the ONLY place trip state changes.
 *
 * State shape
 * -----------
 * {
 *   hydrated: boolean,
 *   data: { trip, columns: {id: Column}, activities: {id: Activity} },
 *   history: { past: Data[], future: Data[] },      // undo / redo snapshots
 *   pendingQueue: Mutation[],                        // offline / optimistic queue
 *   conflict: null | { mutationId, entity, entityId, local, server },
 *   sync: { status, lastSyncedAt, lastError }
 * }
 *
 * Every "user" action is applied optimistically: the reducer computes the next
 * `data`, diffs it against the previous one (by reference — data is immutable)
 * and appends one Mutation per changed entity to `pendingQueue`. All mutations
 * produced by one action share a `groupId`, so a failed sync can roll back the
 * whole action at once (e.g. a cross-column move touches 1 card + 2 columns).
 *
 * The reducer is pure: ids and timestamps arrive in `action.meta`, created by
 * the action creators in TripProvider. That keeps StrictMode double-invocation
 * and the provider's synchronous state mirror deterministic.
 */
import { moveInArray } from '../utils/helpers.js';

export const HISTORY_LIMIT = 100;

export const initialState = {
  hydrated: false,
  data: null,
  history: { past: [], future: [] },
  pendingQueue: [],
  conflict: null,
  sync: { status: 'idle', lastSyncedAt: null, lastError: null },
};

/* ------------------------------------------------------ entity helpers -- */

const COLLECTION = { column: 'columns', activity: 'activities' };

export function getEntity(data, entity, id) {
  if (!data) return null;
  return entity === 'trip' ? data.trip : (data[COLLECTION[entity]][id] ?? null);
}

/** Returns new data with the entity replaced (or removed when value is null). */
function setEntity(data, entity, id, value) {
  if (entity === 'trip') return value ? { ...data, trip: value } : data;
  const key = COLLECTION[entity];
  const collection = { ...data[key] };
  if (value) collection[id] = value;
  else delete collection[id];
  return { ...data, [key]: collection };
}

const touch = (obj, now, patch) => ({ ...obj, ...patch, lastModifiedAt: now });

/** Reference diff between two data snapshots -> list of entity changes. */
export function diffData(prev, next) {
  const changes = [];
  if (prev.trip !== next.trip) {
    changes.push({ entity: 'trip', entityId: next.trip.id, op: 'upsert', before: prev.trip });
  }
  for (const entity of ['column', 'activity']) {
    const key = COLLECTION[entity];
    if (prev[key] === next[key]) continue;
    const ids = new Set([...Object.keys(prev[key]), ...Object.keys(next[key])]);
    for (const id of ids) {
      const a = prev[key][id];
      const b = next[key][id];
      if (a === b) continue;
      changes.push({ entity, entityId: id, op: b ? 'upsert' : 'delete', before: a ?? null });
    }
  }
  return changes;
}

/**
 * Repairs referential integrity (column.activityIds <-> activity.columnId)
 * after merges/rollbacks while preserving object identity when nothing
 * changed, so memoized columns don't re-render needlessly.
 */
export function normalizeData(data) {
  const { columns, activities, trip } = data;
  const firstColumnId = trip.columnOrder.find((id) => columns[id]);
  const listed = new Set();
  let nextColumns = columns;
  let nextActivities = activities;

  for (const col of Object.values(columns)) {
    const clean = [];
    for (const id of col.activityIds) {
      const a = activities[id];
      if (a && a.columnId === col.id && !listed.has(id)) {
        clean.push(id);
        listed.add(id);
      }
    }
    if (clean.length !== col.activityIds.length) {
      if (nextColumns === columns) nextColumns = { ...columns };
      nextColumns[col.id] = { ...col, activityIds: clean };
    }
  }

  for (const a of Object.values(activities)) {
    if (listed.has(a.id)) continue;
    const target = nextColumns[a.columnId] ? a.columnId : firstColumnId;
    if (!target) continue;
    if (target !== a.columnId) {
      if (nextActivities === activities) nextActivities = { ...activities };
      nextActivities[a.id] = { ...a, columnId: target };
    }
    if (nextColumns === columns) nextColumns = { ...columns };
    const col = nextColumns[target];
    nextColumns[target] = { ...col, activityIds: [...col.activityIds, a.id] };
  }

  // Column order must only reference existing columns, each once.
  const order = [...new Set(trip.columnOrder.filter((id) => nextColumns[id]))];
  Object.keys(nextColumns).forEach((id) => !order.includes(id) && order.push(id));
  const nextTrip =
    order.length === trip.columnOrder.length && order.every((id, i) => id === trip.columnOrder[i])
      ? trip
      : { ...trip, columnOrder: order };

  if (nextColumns === columns && nextActivities === activities && nextTrip === trip) return data;
  return { ...data, trip: nextTrip, columns: nextColumns, activities: nextActivities };
}

/**
 * Restoring an undo/redo snapshot must keep the *current* server versions,
 * otherwise the next sync would send a stale baseVersion and conflict with
 * our own earlier writes. Changed entities also get a fresh timestamp so
 * Last-Write-Wins treats the restore as the newest edit.
 */
function carryVersions(restored, current, now) {
  const fix = (target, live) => {
    if (target === live) return target;
    return { ...target, version: live ? live.version : target.version, lastModifiedAt: now };
  };
  const out = { ...restored, trip: fix(restored.trip, current.trip) };
  for (const key of ['columns', 'activities']) {
    if (restored[key] === current[key]) continue;
    const coll = {};
    for (const [id, value] of Object.entries(restored[key]))
      coll[id] = fix(value, current[key][id]);
    out[key] = coll;
  }
  return out;
}

/* ------------------------------------------------------------ commits -- */

function buildMutations(changes, meta) {
  return changes.map((c) => ({
    ...c,
    id: `${meta.groupId}:${c.entity}:${c.entityId}`,
    groupId: meta.groupId,
    label: meta.label ?? 'Change',
    createdAt: meta.now,
    done: false,
  }));
}

/** Applies an optimistic change: new data + history entry + queued mutations. */
function commit(state, nextData, meta, { recordHistory = true } = {}) {
  if (!nextData || nextData === state.data) return state;
  const mutations = buildMutations(diffData(state.data, nextData), meta);
  if (mutations.length === 0) return state;
  return {
    ...state,
    data: nextData,
    history: recordHistory
      ? { past: [...state.history.past, state.data].slice(-HISTORY_LIMIT), future: [] }
      : state.history,
    pendingQueue: [...state.pendingQueue, ...mutations],
  };
}

/* ------------------------------------------------------- data updaters -- */

function addColumn(data, { column }, now) {
  return {
    ...data,
    columns: { ...data.columns, [column.id]: column },
    trip: touch(data.trip, now, { columnOrder: [...data.trip.columnOrder, column.id] }),
  };
}

function patchColumn(data, id, patch, now) {
  const col = data.columns[id];
  if (!col) return data;
  return { ...data, columns: { ...data.columns, [id]: touch(col, now, patch) } };
}

function addActivity(data, { activity, index }, now) {
  const col = data.columns[activity.columnId];
  if (!col) return data;
  const ids = col.activityIds.slice();
  ids.splice(index ?? ids.length, 0, activity.id);
  return {
    ...data,
    activities: { ...data.activities, [activity.id]: activity },
    columns: { ...data.columns, [col.id]: touch(col, now, { activityIds: ids }) },
  };
}

function moveActivity(data, { id, toColumnId, toIndex }, now) {
  const act = data.activities[id];
  const from = act && data.columns[act.columnId];
  const to = data.columns[toColumnId];
  if (!act || !from || !to) return data;

  if (from.id === to.id) {
    const fromIndex = from.activityIds.indexOf(id);
    // toIndex is the insertion point in the list *before* removal.
    const target = toIndex > fromIndex ? toIndex - 1 : toIndex;
    if (target === fromIndex) return data;
    return patchColumn(
      data,
      from.id,
      { activityIds: moveInArray(from.activityIds, fromIndex, target) },
      now,
    );
  }

  const toIds = to.activityIds.slice();
  toIds.splice(Math.max(0, Math.min(toIndex ?? toIds.length, toIds.length)), 0, id);
  return {
    ...data,
    activities: { ...data.activities, [id]: touch(act, now, { columnId: to.id }) },
    columns: {
      ...data.columns,
      [from.id]: touch(from, now, { activityIds: from.activityIds.filter((x) => x !== id) }),
      [to.id]: touch(to, now, { activityIds: toIds }),
    },
  };
}

function updateActivity(data, { id, changes }, now) {
  const act = data.activities[id];
  if (!act) return data;
  const { columnId, ...fields } = changes;
  let next = data;
  if (columnId && columnId !== act.columnId) {
    next = moveActivity(next, { id, toColumnId: columnId, toIndex: undefined }, now);
  }
  const current = next.activities[id];
  const changed = Object.keys(fields).some(
    (k) => JSON.stringify(fields[k]) !== JSON.stringify(current[k]),
  );
  if (!changed) return next;
  return { ...next, activities: { ...next.activities, [id]: touch(current, now, fields) } };
}

function deleteActivity(data, { id }, now) {
  const act = data.activities[id];
  if (!act) return data;
  const activities = { ...data.activities };
  delete activities[id];
  const col = data.columns[act.columnId];
  return {
    ...data,
    activities,
    columns: col
      ? {
          ...data.columns,
          [col.id]: touch(col, now, { activityIds: col.activityIds.filter((x) => x !== id) }),
        }
      : data.columns,
  };
}

/* ------------------------------------------------------- sync helpers -- */

const entityKey = (m) => `${m.entity}:${m.entityId}`;

/** Last-Write-Wins merge of a server snapshot into local data. */
function mergeRemote(data, snapshot, pendingKeys) {
  let next = data;
  const consider = (entity, server) => {
    if (!server || pendingKeys.has(`${entity}:${server.id}`)) return;
    const local = getEntity(next, entity, server.id);
    if (!local || server.lastModifiedAt > local.lastModifiedAt) {
      // Remote is newer -> remote wins (LWW).
      next = setEntity(next, entity, server.id, server);
    } else if (server.version > local.version) {
      // Same content timeline but we missed a version bump: adopt it.
      next = setEntity(next, entity, server.id, { ...local, version: server.version });
    }
  };
  consider('trip', snapshot.trip && snapshot.trip.id === data.trip.id ? snapshot.trip : null);
  Object.values(snapshot.columns ?? {}).forEach((c) => consider('column', c));
  Object.values(snapshot.activities ?? {}).forEach((a) => {
    const before = next.activities[a.id];
    consider('activity', a);
    const after = next.activities[a.id];
    // Day assignment changed remotely: move the id between column lists.
    if (after && before && after.columnId !== before.columnId) {
      const from = next.columns[before.columnId];
      const to = next.columns[after.columnId];
      const columns = { ...next.columns };
      if (from)
        columns[from.id] = { ...from, activityIds: from.activityIds.filter((x) => x !== a.id) };
      if (to && !to.activityIds.includes(a.id))
        columns[to.id] = { ...to, activityIds: [...to.activityIds, a.id] };
      next = { ...next, columns };
    }
  });
  return next === data ? data : normalizeData(next);
}

/** Applies the server's copy of one entity locally (used by "Use Server Version"). */
function applyServerEntity(data, entity, server) {
  const local = getEntity(data, entity, server.id);
  let next = setEntity(data, entity, server.id, server);
  if (entity === 'activity' && local && local.columnId !== server.columnId) {
    const from = next.columns[local.columnId];
    const to = next.columns[server.columnId];
    const columns = { ...next.columns };
    if (from)
      columns[from.id] = { ...from, activityIds: from.activityIds.filter((x) => x !== server.id) };
    if (to) columns[to.id] = { ...to, activityIds: [...to.activityIds, server.id] };
    next = { ...next, columns };
  }
  return normalizeData(next);
}

/* ------------------------------------------------------------ reducer -- */

export function tripReducer(state, action) {
  const meta = action.meta ?? {};
  const now = meta.now;

  switch (action.type) {
    /* ---------- lifecycle ---------- */
    case 'HYDRATE':
      return {
        ...state,
        hydrated: true,
        data: normalizeData(action.data),
        pendingQueue: (action.pendingQueue ?? []).map((m) => ({ ...m, done: false })),
        history: { past: [], future: [] },
      };

    case 'REPLACE_DATA':
      return {
        ...state,
        data: normalizeData(action.data),
        pendingQueue: [],
        conflict: null,
        history: { past: [], future: [] },
      };

    /* ---------- optimistic user actions (undoable) ---------- */
    case 'ADD_COLUMN':
      return commit(state, addColumn(state.data, action.payload, now), meta);

    case 'RENAME_COLUMN':
      return commit(
        state,
        patchColumn(state.data, action.payload.id, { title: action.payload.title }, now),
        meta,
      );

    case 'SET_COLUMN_ARCHIVED':
      return commit(
        state,
        patchColumn(state.data, action.payload.id, { archived: action.payload.archived }, now),
        meta,
      );

    case 'ADD_ACTIVITY':
      return commit(state, addActivity(state.data, action.payload, now), meta);

    case 'UPDATE_ACTIVITY':
      return commit(state, updateActivity(state.data, action.payload, now), meta);

    case 'MOVE_ACTIVITY':
      return commit(state, moveActivity(state.data, action.payload, now), meta);

    case 'DELETE_ACTIVITY':
      return commit(state, deleteActivity(state.data, action.payload, now), meta);

    case 'UPDATE_TRIP':
      return commit(
        state,
        { ...state.data, trip: touch(state.data.trip, now, action.payload) },
        meta,
      );

    case 'UNDO': {
      const { past, future } = state.history;
      if (!past.length) return state;
      const restored = carryVersions(past[past.length - 1], state.data, now);
      const next = commit(state, restored, meta, { recordHistory: false });
      return {
        ...next,
        data: restored,
        history: {
          past: past.slice(0, -1),
          future: [state.data, ...future].slice(0, HISTORY_LIMIT),
        },
      };
    }

    case 'REDO': {
      const { past, future } = state.history;
      if (!future.length) return state;
      const restored = carryVersions(future[0], state.data, now);
      const next = commit(state, restored, meta, { recordHistory: false });
      return {
        ...next,
        data: restored,
        history: { past: [...past, state.data].slice(-HISTORY_LIMIT), future: future.slice(1) },
      };
    }

    /* ---------- sync results ---------- */
    case 'MUTATION_SUCCEEDED': {
      const { mutation, server } = action;
      let data = state.data;
      const current = getEntity(data, mutation.entity, mutation.entityId);
      if (mutation.op === 'upsert' && current && server) {
        data = setEntity(data, mutation.entity, mutation.entityId, {
          ...current,
          version: server.version,
        });
      }
      let queue = state.pendingQueue.map((m) => (m.id === mutation.id ? { ...m, done: true } : m));
      const groupFinished = !queue.some((m) => m.groupId === mutation.groupId && !m.done);
      if (groupFinished) queue = queue.filter((m) => m.groupId !== mutation.groupId);
      return {
        ...state,
        data,
        pendingQueue: queue,
        sync: { ...state.sync, lastSyncedAt: now, lastError: null },
      };
    }

    case 'MUTATION_FAILED': {
      // HTTP 500 -> roll back every entity touched by the failed action.
      const { mutation } = action;
      if (mutation.compensating) return state; // keep revert writes queued for retry
      const group = state.pendingQueue.filter((m) => m.groupId === mutation.groupId);
      let data = state.data;
      for (const m of [...group].reverse()) {
        const live = getEntity(data, m.entity, m.entityId);
        const restored = m.before
          ? { ...m.before, version: live?.version ?? m.before.version }
          : null;
        if (m.entity === 'trip' && !restored) continue;
        data = setEntity(data, m.entity, m.entityId, restored);
      }
      data = normalizeData(data);
      // Parts of the group the server already accepted need a compensating write.
      const compensations = group
        .filter((m) => m.done)
        .map((m) => ({
          ...m,
          id: `${meta.groupId}:${m.entity}:${m.entityId}`,
          groupId: meta.groupId,
          op: getEntity(data, m.entity, m.entityId) ? 'upsert' : 'delete',
          label: `Revert ${m.label}`,
          createdAt: now,
          done: false,
          compensating: true,
        }));
      return {
        ...state,
        data,
        pendingQueue: [
          ...state.pendingQueue.filter((m) => m.groupId !== mutation.groupId),
          ...compensations,
        ],
        sync: { ...state.sync, lastError: action.error ?? 'Sync failed' },
      };
    }

    case 'CONFLICT_DETECTED': {
      const { mutation, server } = action;
      return {
        ...state,
        conflict: {
          mutationId: mutation.id,
          entity: mutation.entity,
          entityId: mutation.entityId,
          label: mutation.label,
          local: getEntity(state.data, mutation.entity, mutation.entityId),
          server,
        },
        sync: { ...state.sync, status: 'conflict' },
      };
    }

    case 'RESOLVE_CONFLICT': {
      const c = state.conflict;
      if (!c) return state;
      if (action.choice === 'mine') {
        // Rebase local draft on the server version; the queued write is retried.
        const live = getEntity(state.data, c.entity, c.entityId);
        const data = live
          ? setEntity(
              state.data,
              c.entity,
              c.entityId,
              touch(live, now, { version: c.server.version }),
            )
          : state.data;
        return { ...state, data, conflict: null, sync: { ...state.sync, status: 'idle' } };
      }
      // "Use Server Version": adopt it and drop pending writes for that entity.
      const key = `${c.entity}:${c.entityId}`;
      return {
        ...state,
        data: applyServerEntity(state.data, c.entity, c.server),
        pendingQueue: state.pendingQueue.filter((m) => entityKey(m) !== key || m.done),
        conflict: null,
        sync: { ...state.sync, status: 'idle', lastSyncedAt: now },
      };
    }

    case 'MERGE_REMOTE': {
      const pendingKeys = new Set(state.pendingQueue.map(entityKey));
      const data = mergeRemote(state.data, action.snapshot, pendingKeys);
      return data === state.data
        ? { ...state, sync: { ...state.sync, lastSyncedAt: now } }
        : { ...state, data, sync: { ...state.sync, lastSyncedAt: now } };
    }

    case 'SET_SYNC_STATUS':
      return state.sync.status === action.status && !action.error
        ? state
        : {
            ...state,
            sync: { ...state.sync, status: action.status, lastError: action.error ?? null },
          };

    default:
      return state;
  }
}
