import { useEffect, useMemo, useRef } from 'react';
import InlineEditor from './InlineEditor.jsx';
import Icon from './Icons.jsx';
import { useTripActions, useTripState } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import { validateBudget, validateTripName, LIMITS } from '../utils/validators.js';
import {
  CURRENCIES,
  computeTripTotals,
  formatDuration,
  formatMoney,
  formatRelativeTime,
  pluralize,
} from '../utils/helpers.js';

const SYNC_UI = {
  idle: {
    label: 'All changes synced',
    icon: 'cloud',
    tone: 'text-emerald-800 bg-emerald-100 dark:text-emerald-100 dark:bg-emerald-900/50',
  },
  syncing: {
    label: 'Syncing',
    icon: 'sync',
    tone: 'text-sky-900 bg-sky-100 dark:text-sky-100 dark:bg-sky-900/50',
  },
  offline: {
    label: 'Offline',
    icon: 'cloudOff',
    tone: 'text-amber-900 bg-amber-100 dark:text-amber-100 dark:bg-amber-900/50',
  },
  error: {
    label: 'Sync error',
    icon: 'alert',
    tone: 'text-red-900 bg-red-100 dark:text-red-100 dark:bg-red-900/50',
  },
  conflict: {
    label: 'Conflict',
    icon: 'alert',
    tone: 'text-red-900 bg-red-100 dark:text-red-100 dark:bg-red-900/50',
  },
};

/** Trip title, budget vs. spend, sync status and UI preferences. */
export default function Header({
  currency,
  onCurrencyChange,
  theme,
  onToggleTheme,
  onReviewConflict,
}) {
  const { data, hydrated, sync, pendingQueue, conflict } = useTripState();
  const actions = useTripActions();
  const { announce } = useToast();

  const totals = useMemo(() => (data ? computeTripTotals(data) : null), [data]);
  const pending = pendingQueue.filter((m) => !m.done).length;

  // aria-live budget warnings — only when the state crosses a threshold.
  const budgetLevel = !totals
    ? 'ok'
    : totals.overBudget
      ? 'over'
      : totals.ratio >= 0.9
        ? 'near'
        : 'ok';
  const prevLevel = useRef(budgetLevel);
  useEffect(() => {
    if (!hydrated) return;
    if (budgetLevel !== prevLevel.current && totals) {
      if (budgetLevel === 'over') {
        announce(
          `Budget warning: trip spend is ${formatMoney(-totals.remaining, currency)} over budget.`,
          'assertive',
        );
      } else if (budgetLevel === 'near') {
        announce(`Heads up: ${Math.round(totals.ratio * 100)}% of the trip budget is used.`);
      } else {
        announce('Trip spend is back within budget.');
      }
    }
    prevLevel.current = budgetLevel;
  }, [budgetLevel, hydrated, totals, currency, announce]);

  const status = conflict
    ? 'conflict'
    : sync.status === 'idle' && pending
      ? 'syncing'
      : sync.status;
  const ui = SYNC_UI[status] ?? SYNC_UI.idle;
  const pct = totals ? Math.min(100, totals.ratio * 100) : 0;

  return (
    <header className="px-4 pt-4 sm:px-6">
      <div className="surface flex flex-wrap items-center gap-x-6 gap-y-4 px-5 py-4">
        {/* ------------ brand + trip name ------------ */}
        <div className="flex min-w-0 flex-[1.4] basis-80 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-700 text-amber-50 shadow-md shadow-teal-900/20 dark:bg-teal-400 dark:text-night">
            <Icon name="compass" className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-[0.18em] text-teal-800 uppercase dark:text-teal-300">
              Wayfarer · Trip planner
            </p>
            {hydrated ? (
              <h1 className="font-display truncate text-2xl leading-tight font-semibold tracking-tight">
                <InlineEditor
                  value={data.trip.name}
                  label="Trip name"
                  maxLength={LIMITS.tripNameMax}
                  validate={validateTripName}
                  onSave={(name) => actions.updateTrip({ name })}
                />
              </h1>
            ) : (
              <div className="skeleton mt-1 h-7 w-56" />
            )}
          </div>
        </div>

        {/* ------------ budget ------------ */}
        <div className="max-w-2xl min-w-[16rem] flex-1 basis-72">
          {totals ? (
            <>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-semibold">
                  <span className="sr-only">Total trip spend: </span>
                  <span className="tabular-nums">{formatMoney(totals.cost, currency)}</span>
                  <span className="font-normal text-ink-soft dark:text-slate-300"> of </span>
                </span>
                <span className="flex min-w-0 items-center gap-1 text-ink-soft dark:text-slate-300">
                  <span className="sr-only">Budget:</span>
                  <InlineEditor
                    value={data.trip.budget}
                    type="number"
                    label="Trip budget in Egyptian pounds"
                    displayValue={formatMoney(totals.budget, currency)}
                    validate={validateBudget}
                    onSave={(budget) => actions.updateTrip({ budget })}
                    className="font-semibold text-ink tabular-nums dark:text-slate-100"
                    inputClassName="w-32"
                  />
                  <span className="text-xs">budget</span>
                </span>
              </div>
              <div
                role="meter"
                aria-label="Trip budget used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(totals.ratio * 100)}
                aria-valuetext={`${Math.round(totals.ratio * 100)}% of budget used`}
                className="mt-2 h-2.5 overflow-hidden rounded-full bg-stone-200 dark:bg-slate-700"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${
                    totals.overBudget
                      ? 'bg-red-600 dark:bg-red-400'
                      : pct >= 90
                        ? 'bg-amber-500'
                        : 'bg-teal-600 dark:bg-teal-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft dark:text-slate-300">
                <span>
                  <strong className="font-semibold text-ink dark:text-slate-100">
                    {pluralize(totals.count, 'activity', 'activities')}
                  </strong>{' '}
                  scheduled · {formatDuration(totals.duration)} total
                </span>
                {totals.overBudget ? (
                  <span
                    role="status"
                    className="rounded-md bg-red-100 px-1.5 py-0.5 font-semibold text-red-900 dark:bg-red-900/50 dark:text-red-100"
                  >
                    Over budget by {formatMoney(-totals.remaining, currency)}
                  </span>
                ) : (
                  <span className="tabular-nums">
                    {formatMoney(totals.remaining, currency)} left
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <div className="skeleton h-4 w-3/4" />
              <div className="skeleton h-2.5" />
            </div>
          )}
        </div>

        {/* ------------ sync + preferences ------------ */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`flex items-center gap-1.5 rounded-xl py-1 pr-1 pl-2.5 text-xs font-semibold ${ui.tone}`}
          >
            <Icon
              name={ui.icon}
              className={`h-4 w-4 ${status === 'syncing' ? 'animate-spin [animation-duration:1.6s]' : ''}`}
            />
            <span title={`Last synced ${formatRelativeTime(sync.lastSyncedAt)}`}>
              {ui.label}
              {pending > 0 && status !== 'conflict' ? ` · ${pending} queued` : ''}
            </span>
            {conflict ? (
              <button
                type="button"
                onClick={onReviewConflict}
                className="rounded-lg bg-white/70 px-2 py-0.5 underline-offset-2 hover:underline dark:bg-black/20"
              >
                Review
              </button>
            ) : (
              <button
                type="button"
                onClick={() => actions.syncNow()}
                className="icon-btn h-6 w-6 text-current"
                aria-label="Sync now"
                title="Sync now"
              >
                <Icon name="sync" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <label className="sr-only" htmlFor="currency-select">
            Display currency
          </label>
          <select
            id="currency-select"
            value={currency}
            onChange={(e) => onCurrencyChange(e.target.value)}
            className="field w-auto py-1.5 pr-8 font-semibold"
          >
            {Object.values(CURRENCIES).map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleTheme}
            className="btn-outline h-9 w-9 p-0"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title="Toggle theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </div>
    </header>
  );
}
