import { Profiler, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import Header from './components/Header.jsx';
import Toolbar from './components/Toolbar.jsx';
import ItineraryBoard from './components/ItineraryBoard.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import { ModalLoading } from './components/Modal.jsx';
import { TripProvider, useTripActions, useTripState } from './context/TripProvider.jsx';
import { loadPreference, savePreference } from './services/storage.js';
import { generateSeedData } from './utils/seed.js';
import { onRenderCallback } from './utils/profiler.js';
import {
  CURRENCIES,
  filtersToSearch,
  hasActiveFilters,
  isEditableTarget,
  matchesFilters,
  parseFiltersFromSearch,
} from './utils/helpers.js';

// Code-split: these chunks are only downloaded the first time they open.
const ActivityDetailModal = lazy(() => import('./components/ActivityDetailModal.jsx'));
const ConflictModal = lazy(() => import('./components/ConflictModal.jsx'));

function systemTheme() {
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

/** Throws during render — used by Dev tools to demo the ErrorBoundary. */
function Crash() {
  throw new Error('Simulated render crash (triggered from Dev tools).');
}

function Workspace() {
  const state = useTripState();
  const actions = useTripActions();
  const { toast, announce } = useToast();
  const { data, hydrated, conflict } = state;

  /* ---------------- local UI state (never in the global reducer) ------- */
  const [theme, setTheme] = useState(() => loadPreference('theme', systemTheme()));
  const [themeExplicit, setThemeExplicit] = useState(() => loadPreference('theme', null) !== null);
  const [currency, setCurrency] = useState(() => {
    const saved = loadPreference('currency', 'EGP');
    return CURRENCIES[saved] ? saved : 'EGP';
  });
  const [filters, setFilters] = useState(() => parseFiltersFromSearch(window.location.search));
  const [modal, setModal] = useState(null); // { mode, activityId?, columnId? }
  const [confirm, setConfirm] = useState(null); // { kind, id? }
  const [dismissedConflict, setDismissedConflict] = useState(null);
  const [crash, setCrash] = useState(false);

  /* ---------------- effect: theme class on <html> ----------------------- */
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    if (themeExplicit) savePreference('theme', theme);
  }, [theme, themeExplicit]);

  // Follow the OS theme until the user picks one explicitly.
  useEffect(() => {
    if (themeExplicit || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setTheme(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeExplicit]);

  useEffect(() => {
    savePreference('currency', currency);
  }, [currency]);

  /* ---------------- effect: filters <-> URLSearchParams ----------------- */
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const next = filtersToSearch(filters, search);
    if (next === search || (next === '' && search === '')) return;
    const current = parseFiltersFromSearch(search);
    const tagsChanged = current.tags.join(',') !== filters.tags.join(',');
    // Discrete tag toggles create history entries; typing replaces in place.
    window.history[tagsChanged ? 'pushState' : 'replaceState'](
      null,
      '',
      `${pathname}${next}${hash}`,
    );
  }, [filters]);

  useEffect(() => {
    const onPopState = () => setFilters(parseFiltersFromSearch(window.location.search));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  /* ---------------- effect: ?seed loads public/seed-data.json ----------- */
  useEffect(() => {
    if (!hydrated) return undefined;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('seed')) return undefined;
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}seed-data.json`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Run `npm run seed` first.'))))
      .then((seed) => {
        actions.replaceData(seed);
        toast({
          type: 'success',
          title: `Loaded ${Object.keys(seed.activities).length} seeded activities`,
        });
      })
      .catch((err) => {
        if (err.name !== 'AbortError')
          toast({ type: 'error', title: 'Seed file not found', message: err.message });
      })
      .finally(() => {
        params.delete('seed');
        const qs = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
      });
    return () => controller.abort();
  }, [hydrated, actions, toast]);

  /* ---------------- derived counts for the toolbar ---------------------- */
  const { matchCount, totalCount } = useMemo(() => {
    if (!data) return { matchCount: 0, totalCount: 0 };
    let total = 0;
    let match = 0;
    const filtering = hasActiveFilters(filters);
    for (const colId of data.trip.columnOrder) {
      const col = data.columns[colId];
      if (!col || col.archived) continue;
      for (const id of col.activityIds) {
        total += 1;
        if (!filtering || matchesFilters(data.activities[id], filters)) match += 1;
      }
    }
    return { matchCount: match, totalCount: total };
  }, [data, filters]);

  /* ---------------- stable callbacks for memoized children -------------- */
  const openActivity = useCallback((activityId, mode) => setModal({ mode, activityId }), []);
  const addActivityTo = useCallback((columnId) => setModal({ mode: 'create', columnId }), []);
  const requestDelete = useCallback((id) => setConfirm({ kind: 'delete', id }), []);
  const requestArchive = useCallback((id) => setConfirm({ kind: 'archive', id }), []);
  const closeModal = useCallback(() => setModal(null), []);

  const quickAdd = useCallback(() => {
    const s = actions.getState().data;
    if (!s) return;
    const first = s.trip.columnOrder.find((id) => s.columns[id] && !s.columns[id].archived);
    if (first) setModal({ mode: 'create', columnId: first });
    else
      toast({
        type: 'info',
        title: 'Add a day first',
        message: 'Restore or add a day column to add activities.',
      });
  }, [actions, toast]);

  /* ---------------- effect: global keyboard shortcuts ------------------- */
  const dialogOpen = Boolean(
    modal || confirm || (conflict && dismissedConflict !== conflict.mutationId),
  );
  useEffect(() => {
    const onKeyDown = (e) => {
      if (dialogOpen || !hydrated) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const typing = isEditableTarget(e.target);

      if ((mod && key === 'n' && !e.shiftKey) || (e.altKey && key === 'n')) {
        if (typing) return; // quick-add only when focus is outside form inputs
        e.preventDefault();
        quickAdd();
        return;
      }
      if (!mod || typing) return; // let inputs keep their native undo/redo
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        announce(actions.undo() ? 'Undid last change.' : 'Nothing to undo.');
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        announce(actions.redo() ? 'Redid change.' : 'Nothing to redo.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialogOpen, hydrated, quickAdd, actions, announce]);

  /* ---------------- confirm dialog actions ------------------------------ */
  const confirmCopy = useMemo(() => {
    if (!confirm || !data) return null;
    switch (confirm.kind) {
      case 'delete':
        return {
          title: 'Delete activity?',
          message: `“${data.activities[confirm.id]?.title}” will be removed from your itinerary.`,
          confirmLabel: 'Delete',
        };
      case 'archive': {
        const col = data.columns[confirm.id];
        return {
          title: `Archive “${col?.title}”?`,
          message: `The day and its ${col?.activityIds.length ?? 0} activities will be hidden from the board and excluded from trip totals. You can restore it from the toolbar.`,
          confirmLabel: 'Archive day',
        };
      }
      case 'seed':
        return {
          title: 'Replace trip with 520 seeded activities?',
          message:
            'Your current itinerary will be replaced by a generated dataset for performance testing.',
          confirmLabel: 'Seed data',
        };
      case 'reset':
        return {
          title: 'Reset to the starter trip?',
          message: 'All local data and queued changes will be cleared.',
          confirmLabel: 'Reset',
        };
      default:
        return null;
    }
  }, [confirm, data]);

  const handleConfirm = async () => {
    const { kind, id } = confirm;
    setConfirm(null);
    if (kind === 'delete') {
      const title = data.activities[id]?.title;
      actions.deleteActivity(id);
      announce(`Deleted "${title}". Press Control Z to undo.`);
    } else if (kind === 'archive') {
      const title = data.columns[id]?.title;
      actions.setColumnArchived(id, true);
      announce(`Archived ${title}.`);
    } else if (kind === 'seed') {
      actions.replaceData(generateSeedData());
      toast({
        type: 'success',
        title: 'Seeded 520 activities',
        message: 'Columns above 30 cards are now virtualized.',
      });
    } else if (kind === 'reset') {
      await actions.resetAll();
      toast({ type: 'success', title: 'Trip reset', message: 'Starter itinerary restored.' });
    }
  };

  const showConflict = conflict && dismissedConflict !== conflict.mutationId;

  return (
    <div className="flex h-dvh flex-col">
      <a
        href="#board"
        className="sr-only-focusable fixed top-2 left-2 z-[70] rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white"
      >
        Skip to itinerary
      </a>
      <Header
        currency={currency}
        onCurrencyChange={setCurrency}
        theme={theme}
        onToggleTheme={() => {
          setThemeExplicit(true);
          setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
        }}
        onReviewConflict={() => setDismissedConflict(null)}
      />

      <ErrorBoundary onRetry={() => setCrash(false)} onReset={actions.resetAll}>
        <Toolbar
          filters={filters}
          onFiltersChange={setFilters}
          matchCount={matchCount}
          totalCount={totalCount}
          onQuickAdd={quickAdd}
          onRequestSeed={() => setConfirm({ kind: 'seed' })}
          onRequestReset={() => setConfirm({ kind: 'reset' })}
          onCrash={() => setCrash(true)}
        />
        <main
          id="board"
          tabIndex={-1}
          aria-label="Itinerary board"
          className="flex min-h-0 flex-1 flex-col focus:outline-none"
        >
          {crash && <Crash />}
          <Profiler id="ItineraryBoard" onRender={onRenderCallback}>
            <ItineraryBoard
              filters={filters}
              currency={currency}
              onOpenActivity={openActivity}
              onAddActivity={addActivityTo}
              onRequestDelete={requestDelete}
              onRequestArchive={requestArchive}
            />
          </Profiler>
        </main>
      </ErrorBoundary>

      {modal && hydrated && (
        <Suspense fallback={<ModalLoading label="Loading activity details…" />}>
          <ActivityDetailModal
            key={`${modal.mode}-${modal.activityId ?? modal.columnId}`}
            mode={modal.mode}
            activityId={modal.activityId}
            defaultColumnId={modal.columnId}
            currency={currency}
            onClose={closeModal}
            onRequestDelete={requestDelete}
          />
        </Suspense>
      )}

      {showConflict && (
        <Suspense fallback={<ModalLoading label="Loading conflict details…" />}>
          <ConflictModal
            conflict={conflict}
            currency={currency}
            onResolve={(choice) => {
              actions.resolveConflict(choice);
              announce(
                choice === 'mine' ? 'Kept your version. Syncing again.' : 'Server version applied.',
              );
            }}
            onDismiss={() => setDismissedConflict(conflict.mutationId)}
          />
        </Suspense>
      )}

      {confirm && confirmCopy && (
        <ConfirmDialog
          {...confirmCopy}
          tone={confirm.kind === 'seed' ? 'warning' : 'danger'}
          onConfirm={handleConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

export default function App({ mockReady }) {
  return (
    <ToastProvider>
      <TripProvider mockReady={mockReady}>
        <Workspace />
      </TripProvider>
    </ToastProvider>
  );
}
