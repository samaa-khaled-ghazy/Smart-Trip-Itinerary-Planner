import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { tripReducer, initialState, getEntity } from './tripReducer.js';
import { loadTripState, saveTripState, clearTripState } from '../services/storage.js';
import {
  pushMutation,
  fetchServerSnapshot,
  isOnline,
  ApiError,
  NetworkError,
} from '../services/api.js';
import { isValidTripData } from '../utils/validators.js';
import { createStarterTrip } from '../utils/seed.js';
import { uuid, pluralize, sameContent } from '../utils/helpers.js';
import { useToast } from '../components/Toast.jsx';
import { resetMockServer } from '../mocks/handlers.js';

/**
 * Two contexts on purpose:
 *  - TripStateContext changes on every edit (consumed by Header/Toolbar/Board).
 *  - TripActionsContext is created once and never changes, so memoized
 *    children (DayColumn, ActivityCard) can call actions without
 *    re-rendering when unrelated state changes.
 */
const TripStateContext = createContext(null);
const TripActionsContext = createContext(null);

export const SYNC_INTERVAL_MS = 45_000; // periodic background sync (30–60 s window)
const PERSIST_DEBOUNCE_MS = 250;
const MIN_SKELETON_MS = 450;

const meta = (label) => ({ groupId: uuid(), now: new Date().toISOString(), label });

export function TripProvider({ children, mockReady = Promise.resolve(true) }) {
  const [state, dispatch] = useReducer(tripReducer, initialState);
  const { toast, announce } = useToast();

  /*
   * Synchronous mirror of the reducer state. The async sync loop needs the
   * latest queue *between* awaits, before React has re-rendered. Every
   * dispatch goes through `dispatchSync`, which runs the same pure reducer on
   * the mirror, so `stateRef.current` and React's state never diverge.
   */
  const stateRef = useRef(initialState);
  const dispatchSync = useCallback((action) => {
    stateRef.current = tripReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  const toastRef = useRef({ toast, announce });
  useEffect(() => {
    toastRef.current = { toast, announce };
  }, [toast, announce]);

  /* -------------------------------------------- 1. hydrate from storage -- */
  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    loadTripState()
      .then((record) => {
        const data = isValidTripData(record?.data) ? record.data : createStarterTrip();
        const wait = Math.max(0, MIN_SKELETON_MS - (Date.now() - started));
        setTimeout(() => {
          if (!cancelled)
            dispatchSync({ type: 'HYDRATE', data, pendingQueue: record?.pendingQueue });
        }, wait);
      })
      .catch(() => {
        if (!cancelled) dispatchSync({ type: 'HYDRATE', data: createStarterTrip() });
      });
    return () => {
      cancelled = true;
    };
  }, [dispatchSync]);

  /* -------------------------------------------- 2. persist on change ---- */
  useEffect(() => {
    if (!state.hydrated) return undefined;
    const timer = setTimeout(() => {
      saveTripState({
        data: state.data,
        pendingQueue: state.pendingQueue.filter((m) => !m.done),
      });
    }, PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [state.hydrated, state.data, state.pendingQueue]);

  /* -------------------------------------------- 3. sync engine ---------- */
  const flushingRef = useRef(false);
  const rerunRef = useRef(false);

  const flush = useCallback(async () => {
    if (flushingRef.current) {
      rerunRef.current = true;
      return;
    }
    flushingRef.current = true;
    try {
      await mockReady;
      for (;;) {
        const s = stateRef.current;
        if (!s.hydrated || s.conflict) break;
        const m = s.pendingQueue.find((x) => !x.done);
        if (!m) {
          dispatchSync({ type: 'SET_SYNC_STATUS', status: 'idle' });
          break;
        }
        if (!isOnline()) {
          dispatchSync({ type: 'SET_SYNC_STATUS', status: 'offline' });
          break;
        }
        dispatchSync({ type: 'SET_SYNC_STATUS', status: 'syncing' });

        // Send every mutation produced by the same user action in parallel
        // (e.g. a cross-day move = 1 card + 2 columns), then settle them.
        const batch = s.pendingQueue.filter((x) => !x.done && x.groupId === m.groupId);
        const results = await Promise.allSettled(
          batch.map((mut) => {
            const live = getEntity(stateRef.current.data, mut.entity, mut.entityId);
            // Entity deleted locally afterwards — the later delete covers it.
            if (mut.op === 'upsert' && !live) return Promise.resolve(null);
            const baseVersion = live?.version ?? mut.before?.version ?? 0;
            return pushMutation(mut, live, baseVersion);
          }),
        );

        let failed500 = null;
        let conflictAt = null;
        let networkError = null;
        results.forEach((r, i) => {
          const mut = batch[i];
          const err = r.reason;
          const live = getEntity(stateRef.current.data, mut.entity, mut.entityId);
          if (r.status === 'fulfilled') {
            dispatchSync({
              type: 'MUTATION_SUCCEEDED',
              mutation: mut,
              server: r.value,
              meta: meta(),
            });
          } else if (
            err instanceof ApiError &&
            err.status === 409 &&
            sameContent(live, err.body.server)
          ) {
            // Nothing actually differs — just adopt the server's version number.
            dispatchSync({
              type: 'MUTATION_SUCCEEDED',
              mutation: mut,
              server: err.body.server,
              meta: meta(),
            });
          } else if (err instanceof ApiError && err.status === 409) {
            conflictAt ??= { mutation: mut, server: err.body.server };
          } else if (err instanceof ApiError && err.status >= 500) {
            failed500 ??= { mutation: mut, error: err };
          } else {
            networkError ??= err;
          }
        });

        if (failed500 && !failed500.mutation.compensating) {
          // Optimistic rollback: revert every entity touched by this action.
          const { mutation, error } = failed500;
          dispatchSync({ type: 'MUTATION_FAILED', mutation, error: error.message, meta: meta() });
          toastRef.current.toast({
            type: 'error',
            title: `Couldn't save: ${mutation.label}`,
            message: `Server returned ${error.status}. Your change was reverted.`,
          });
          toastRef.current.announce(
            `Could not save ${mutation.label}. The change was reverted.`,
            'assertive',
          );
          continue;
        }
        if (conflictAt) {
          dispatchSync({ type: 'CONFLICT_DETECTED', ...conflictAt });
          toastRef.current.announce(
            `Sync conflict on "${conflictAt.mutation.label}". Choose which version to keep.`,
            'assertive',
          );
          break;
        }
        if (failed500 || networkError) {
          const err = networkError ?? failed500.error;
          dispatchSync({
            type: 'SET_SYNC_STATUS',
            status: err instanceof NetworkError ? 'offline' : 'error',
            error: err.message,
          });
          break;
        }
      }
    } finally {
      flushingRef.current = false;
    }
    if (rerunRef.current) {
      rerunRef.current = false;
      flush();
    }
  }, [dispatchSync, mockReady]);

  /** Pulls the server snapshot and merges it with Last-Write-Wins. */
  const pull = useCallback(async () => {
    const s = stateRef.current;
    if (!s.hydrated || s.conflict || !isOnline()) return;
    try {
      await mockReady;
      const snapshot = await fetchServerSnapshot();
      dispatchSync({ type: 'MERGE_REMOTE', snapshot, meta: meta() });
    } catch {
      /* offline / server down — the next tick will retry */
    }
  }, [dispatchSync, mockReady]);

  const syncNow = useCallback(async () => {
    await flush();
    await pull();
  }, [flush, pull]);

  // Optimistic writes: try to send as soon as something is queued.
  const queueLength = state.pendingQueue.filter((m) => !m.done).length;
  useEffect(() => {
    if (state.hydrated && queueLength > 0) flush();
  }, [state.hydrated, queueLength, flush]);

  // After a conflict is resolved, resume the queue.
  const hasConflict = Boolean(state.conflict);
  useEffect(() => {
    if (state.hydrated && !hasConflict) flush();
  }, [state.hydrated, hasConflict, flush]);

  // First pull once hydrated.
  useEffect(() => {
    if (state.hydrated) pull();
  }, [state.hydrated, pull]);

  /* -------- 4. background sync: reconnect listener + periodic timer ----- */
  useEffect(() => {
    if (!state.hydrated) return undefined;

    const handleOnline = () => {
      const pending = stateRef.current.pendingQueue.filter((m) => !m.done).length;
      if (!isOnline()) return;
      toastRef.current.toast({
        type: 'success',
        title: 'Back online',
        message: pending
          ? `Syncing ${pluralize(pending, 'queued change')}…`
          : 'Everything is up to date.',
        duration: 3500,
      });
      syncNow();
    };
    const handleOffline = () => {
      dispatchSync({ type: 'SET_SYNC_STATUS', status: 'offline' });
      toastRef.current.toast({
        type: 'info',
        title: 'You are offline',
        message: 'Keep planning — changes are saved locally and will sync later.',
        duration: 4000,
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const interval = setInterval(syncNow, SYNC_INTERVAL_MS);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [state.hydrated, syncNow, dispatchSync]);

  /* -------------------------------------------- 5. action creators ------ */
  const actions = useMemo(() => {
    const titleOf = (id) => stateRef.current.data?.activities[id]?.title ?? 'activity';
    const columnTitle = (id) => stateRef.current.data?.columns[id]?.title ?? 'day';

    return {
      addColumn(title) {
        const now = new Date().toISOString();
        const column = {
          id: uuid(),
          title,
          archived: false,
          activityIds: [],
          version: 0,
          lastModifiedAt: now,
        };
        dispatchSync({
          type: 'ADD_COLUMN',
          payload: { column },
          meta: { ...meta(`Add day "${title}"`), now },
        });
        return column.id;
      },
      renameColumn(id, title) {
        dispatchSync({
          type: 'RENAME_COLUMN',
          payload: { id, title },
          meta: meta(`Rename day to "${title}"`),
        });
      },
      setColumnArchived(id, archived) {
        dispatchSync({
          type: 'SET_COLUMN_ARCHIVED',
          payload: { id, archived },
          meta: meta(`${archived ? 'Archive' : 'Restore'} "${columnTitle(id)}"`),
        });
      },
      addActivity(fields, columnId, index) {
        const now = new Date().toISOString();
        const activity = {
          id: uuid(),
          ...fields,
          columnId,
          version: 0,
          createdAt: now,
          lastModifiedAt: now,
        };
        dispatchSync({
          type: 'ADD_ACTIVITY',
          payload: { activity, index },
          meta: { ...meta(`Add "${fields.title}"`), now },
        });
        return activity.id;
      },
      updateActivity(id, changes) {
        dispatchSync({
          type: 'UPDATE_ACTIVITY',
          payload: { id, changes },
          meta: meta(`Edit "${titleOf(id)}"`),
        });
      },
      moveActivity(id, toColumnId, toIndex) {
        dispatchSync({
          type: 'MOVE_ACTIVITY',
          payload: { id, toColumnId, toIndex },
          meta: meta(`Move "${titleOf(id)}"`),
        });
      },
      deleteActivity(id) {
        dispatchSync({
          type: 'DELETE_ACTIVITY',
          payload: { id },
          meta: meta(`Delete "${titleOf(id)}"`),
        });
      },
      updateTrip(changes) {
        dispatchSync({ type: 'UPDATE_TRIP', payload: changes, meta: meta('Update trip settings') });
      },
      undo() {
        const can = stateRef.current.history.past.length > 0;
        if (can) dispatchSync({ type: 'UNDO', meta: meta('Undo') });
        return can;
      },
      redo() {
        const can = stateRef.current.history.future.length > 0;
        if (can) dispatchSync({ type: 'REDO', meta: meta('Redo') });
        return can;
      },
      resolveConflict(choice) {
        dispatchSync({ type: 'RESOLVE_CONFLICT', choice, meta: meta('Resolve conflict') });
      },
      replaceData(data) {
        resetMockServer();
        dispatchSync({ type: 'REPLACE_DATA', data });
      },
      async resetAll() {
        await clearTripState();
        resetMockServer();
        dispatchSync({ type: 'REPLACE_DATA', data: createStarterTrip() });
      },
      syncNow,
      getState: () => stateRef.current,
    };
  }, [dispatchSync, syncNow]);

  return (
    <TripActionsContext.Provider value={actions}>
      <TripStateContext.Provider value={state}>{children}</TripStateContext.Provider>
    </TripActionsContext.Provider>
  );
}

export function useTripState() {
  const ctx = useContext(TripStateContext);
  if (!ctx) throw new Error('useTripState must be used inside <TripProvider>');
  return ctx;
}

export function useTripActions() {
  const ctx = useContext(TripActionsContext);
  if (!ctx) throw new Error('useTripActions must be used inside <TripProvider>');
  return ctx;
}

export default TripProvider;
