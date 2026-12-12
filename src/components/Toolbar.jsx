import { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icons.jsx';
import DevPanel from './DevPanel.jsx';
import { useTripActions, useTripState } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import { CATEGORY_TAGS, TAG_DOTS, hasActiveFilters, isMac, pluralize } from '../utils/helpers.js';

const SEARCH_DEBOUNCE_MS = 150;

/** Search, tag filters, undo/redo, quick add, archived days and dev tools. */
export default function Toolbar({
  filters,
  onFiltersChange,
  matchCount,
  totalCount,
  onQuickAdd,
  onRequestSeed,
  onRequestReset,
  onCrash,
}) {
  const { data, history, hydrated } = useTripState();
  const actions = useTripActions();
  const { announce } = useToast();
  const searchId = useId();
  const [query, setQuery] = useState(filters.q);
  const [devOpen, setDevOpen] = useState(false);
  const mod = isMac() ? '⌘' : 'Ctrl';

  // Keep the input in sync when filters change from the URL (back/forward).
  const lastPushed = useRef(filters.q);
  useEffect(() => {
    if (filters.q !== lastPushed.current) {
      lastPushed.current = filters.q;
      setQuery(filters.q);
    }
  }, [filters.q]);

  // Debounce typing -> filters (and therefore the URL).
  useEffect(() => {
    if (query === filters.q) return undefined;
    const timer = setTimeout(() => {
      lastPushed.current = query;
      onFiltersChange((f) => ({ ...f, q: query }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, filters.q, onFiltersChange]);

  // aria-live: announce filter results once the user pauses.
  const active = hasActiveFilters(filters);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      announce(
        active
          ? `${pluralize(matchCount, 'activity', 'activities')} match the current filters.`
          : `Filters cleared. Showing all ${pluralize(totalCount, 'activity', 'activities')}.`,
      );
    }, 600);
    return () => clearTimeout(timer);
  }, [filters, matchCount, totalCount, active, announce]);

  const toggleTag = (tag) =>
    onFiltersChange((f) => ({
      ...f,
      tags: f.tags.includes(tag) ? f.tags.filter((t) => t !== tag) : [...f.tags, tag],
    }));

  const clearFilters = () => {
    setQuery('');
    lastPushed.current = '';
    onFiltersChange({ q: '', tags: [] });
  };

  const archived = hydrated
    ? data.trip.columnOrder.map((id) => data.columns[id]).filter((c) => c?.archived)
    : [];

  return (
    <section aria-label="Search, filters and actions" className="px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {/* search */}
        <div className="relative min-w-[14rem] flex-1 basis-64 sm:max-w-sm">
          <label htmlFor={searchId} className="sr-only">
            Search activities
          </label>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-soft dark:text-slate-400"
          />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, notes, tags…"
            className="field rounded-2xl py-2.5 pl-9"
            autoComplete="off"
          />
        </div>

        {/* tag filters */}
        <fieldset className="flex flex-wrap items-center gap-1.5">
          <legend className="sr-only">Filter by category</legend>
          {CATEGORY_TAGS.map((tag) => {
            const on = filters.tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTag(tag)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  on
                    ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-300 dark:bg-teal-300 dark:text-night'
                    : 'border-stone-300 bg-white/70 text-ink hover:border-stone-400 dark:border-slate-600 dark:bg-night-2 dark:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${on ? 'bg-current' : TAG_DOTS[tag]}`}
                />
                {tag}
              </button>
            );
          })}
          {active && (
            <button type="button" onClick={clearFilters} className="btn-ghost px-2 py-1 text-xs">
              <Icon name="x" className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </fieldset>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {active && (
            <span className="mr-1 rounded-lg bg-teal-100 px-2 py-1 text-xs font-semibold text-teal-900 dark:bg-teal-900/50 dark:text-teal-100">
              {matchCount} / {totalCount} shown
            </span>
          )}
          <button
            type="button"
            className="btn-ghost h-9 w-9 p-0"
            onClick={() => actions.undo()}
            disabled={!history.past.length}
            aria-label={`Undo (${mod}+Z)`}
            title={`Undo (${mod}+Z)`}
          >
            <Icon name="undo" />
          </button>
          <button
            type="button"
            className="btn-ghost h-9 w-9 p-0"
            onClick={() => actions.redo()}
            disabled={!history.future.length}
            aria-label={`Redo (${mod}+Y)`}
            title={`Redo (${mod}+Y)`}
          >
            <Icon name="redo" />
          </button>

          {archived.length > 0 && (
            <details className="relative">
              <summary className="btn-outline cursor-pointer list-none py-1.5 [&::-webkit-details-marker]:hidden">
                <Icon name="archive" /> Archived ({archived.length})
              </summary>
              <ul className="surface absolute right-0 z-30 mt-2 w-64 p-2">
                {archived.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-stone-900/5 dark:hover:bg-white/5"
                  >
                    <span className="truncate">{c.title}</span>
                    <button
                      type="button"
                      className="btn-ghost px-2 py-1 text-xs"
                      onClick={() => actions.setColumnArchived(c.id, false)}
                    >
                      <Icon name="restore" className="h-3.5 w-3.5" /> Restore
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <details className="relative">
            <summary
              className="btn-ghost cursor-pointer list-none py-1.5 [&::-webkit-details-marker]:hidden"
              title="Keyboard shortcuts"
            >
              <Icon name="keyboard" /> <span className="hidden lg:inline">Shortcuts</span>
            </summary>
            <div className="surface absolute right-0 z-30 mt-2 w-72 p-4 text-sm">
              <p className="font-display mb-2 font-semibold">Keyboard shortcuts</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                {[
                  [`${mod}+Z`, 'Undo'],
                  [`${mod}+Y`, 'Redo'],
                  [`${mod}+N · Alt+N`, 'Quick-add activity'],
                  ['Enter', 'Open focused card'],
                  ['E', 'Edit focused card'],
                  ['Alt+← / →', 'Move card to prev / next day'],
                  ['Alt+↑ / ↓', 'Reorder card in its day'],
                  ['Delete', 'Delete focused card'],
                  ['Esc', 'Close dialog / cancel edit'],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt>
                      <kbd className="rounded-md border border-stone-300 bg-white px-1.5 py-0.5 font-sans font-semibold dark:border-slate-600 dark:bg-night">
                        {k}
                      </kbd>
                    </dt>
                    <dd className="text-ink-soft dark:text-slate-300">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-[11px] text-ink-soft dark:text-slate-400">
                Some browsers reserve {mod}+N for “new window” — Alt+N always works.
              </p>
            </div>
          </details>

          <button
            type="button"
            className="btn-ghost h-9 px-2.5"
            aria-expanded={devOpen}
            aria-controls="dev-panel"
            onClick={() => setDevOpen((o) => !o)}
          >
            <Icon name="wrench" /> <span className="hidden lg:inline">Dev tools</span>
          </button>

          <button
            type="button"
            className="btn-primary"
            onClick={onQuickAdd}
            disabled={!hydrated}
            title={`${mod}+N`}
          >
            <Icon name="plus" /> New activity
          </button>
        </div>
      </div>

      {devOpen && (
        <DevPanel
          onClose={() => setDevOpen(false)}
          onRequestSeed={onRequestSeed}
          onRequestReset={onRequestReset}
          onCrash={onCrash}
        />
      )}
    </section>
  );
}
