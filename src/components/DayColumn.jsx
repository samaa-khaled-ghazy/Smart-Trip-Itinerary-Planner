import { memo, useEffect, useId, useRef, useState } from 'react';
import ActivityCard, { DRAG_MIME } from './ActivityCard.jsx';
import InlineEditor from './InlineEditor.jsx';
import Icon from './Icons.jsx';
import { useTripActions } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import { validateColumnTitle, LIMITS } from '../utils/validators.js';
import {
  CARD_ROW_HEIGHT,
  VIRTUALIZE_THRESHOLD,
  OVERPACKED_MINUTES,
  formatDuration,
  formatDurationLong,
  formatMoney,
  pluralize,
} from '../utils/helpers.js';

const OVERSCAN = 4;
const EDGE_SCROLL_PX = 48;

/**
 * A day column: header with live rollups + overpacked warning, a drop zone,
 * and a card list that switches to custom windowing above 30 cards.
 *
 * Every card row has a fixed height (CARD_ROW_HEIGHT), which makes both the
 * virtual window and the drop-index maths O(1): index = round(y / rowHeight).
 */
function DayColumn({
  column,
  activities,
  totalDuration,
  totalCost,
  totalCount,
  filtered,
  currency,
  hintId,
  onOpen,
  onEdit,
  onDelete,
  onKeyboardMove,
  onDropActivity,
  onAddActivity,
  onRequestArchive,
}) {
  const actions = useTripActions();
  const { announce } = useToast();
  const headingId = useId();
  const scrollRef = useRef(null);
  const listRef = useRef(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(640);

  const overpacked = totalDuration > OVERPACKED_MINUTES;
  const virtualized = activities.length > VIRTUALIZE_THRESHOLD;
  const count = activities.length;

  // Track the scroll viewport height for the virtual window.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setViewport(entry.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Announce when the day *becomes* overpacked (not on every render).
  const wasOverpacked = useRef(overpacked);
  useEffect(() => {
    if (overpacked && !wasOverpacked.current) {
      announce(
        `Warning: ${column.title} is overpacked with ${formatDurationLong(totalDuration)} scheduled, more than 12 hours.`,
        'assertive',
      );
    }
    wasOverpacked.current = overpacked;
  }, [overpacked, column.title, totalDuration, announce]);

  /* ---------------------------------------------------- windowing ----- */
  let start = 0;
  let end = count;
  if (virtualized) {
    start = Math.max(0, Math.floor(scrollTop / CARD_ROW_HEIGHT) - OVERSCAN);
    end = Math.min(count, Math.ceil((scrollTop + viewport) / CARD_ROW_HEIGHT) + OVERSCAN);
  }
  const rendered = activities.slice(start, end);

  /* ---------------------------------------------------- drag & drop --- */
  const indexFromEvent = (e) => {
    const list = listRef.current;
    if (!list) return 0;
    const y = e.clientY - list.getBoundingClientRect().top;
    return Math.max(0, Math.min(count, Math.round(y / CARD_ROW_HEIGHT)));
  };

  const handleDragOver = (e) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const idx = indexFromEvent(e);
    if (idx !== dropIndex) setDropIndex(idx);
    // Auto-scroll long columns while dragging near the edges.
    const sc = scrollRef.current;
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (e.clientY < r.top + EDGE_SCROLL_PX) sc.scrollTop -= 12;
      else if (e.clientY > r.bottom - EDGE_SCROLL_PX) sc.scrollTop += 12;
    }
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDropIndex(null);
  };

  const handleDrop = (e) => {
    const id = e.dataTransfer.getData(DRAG_MIME);
    if (!id) return;
    e.preventDefault();
    const idx = indexFromEvent(e);
    setDropIndex(null);
    onDropActivity(
      id,
      column.id,
      activities.map((a) => a.id),
      idx,
    );
  };

  // Latest handlers in a ref so the native listeners are attached only once.
  const dndRef = useRef(null);
  useEffect(() => {
    dndRef.current = { handleDragOver, handleDragLeave, handleDrop };
  });
  const sectionRef = useRef(null);
  useEffect(() => {
    const el = sectionRef.current;
    const over = (e) => dndRef.current.handleDragOver(e);
    const leave = (e) => dndRef.current.handleDragLeave(e);
    const drop = (e) => dndRef.current.handleDrop(e);
    el.addEventListener('dragover', over);
    el.addEventListener('dragleave', leave);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragover', over);
      el.removeEventListener('dragleave', leave);
      el.removeEventListener('drop', drop);
    };
  }, []);

  const isDropTarget = dropIndex !== null;
  const loadPct = Math.min(100, (totalDuration / OVERPACKED_MINUTES) * 100);

  return (
    <section
      aria-labelledby={headingId}
      data-column-id={column.id}
      ref={sectionRef}
      className={`flex max-h-full w-[19rem] shrink-0 flex-col rounded-3xl border transition-[background-color,border-color,box-shadow] ${
        isDropTarget
          ? 'border-teal-600 bg-teal-50/90 shadow-lg ring-4 ring-teal-600/15 dark:border-teal-300 dark:bg-teal-950/40 dark:ring-teal-300/15'
          : 'border-stone-200/90 bg-paper-2/70 dark:border-slate-700/80 dark:bg-night-2/70'
      }`}
    >
      {/* ---------- header & rollups ---------- */}
      <header className="px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-2">
          <h2
            id={headingId}
            className="font-display min-w-0 flex-1 text-[1.05rem] font-semibold tracking-tight"
          >
            <InlineEditor
              value={column.title}
              label="Day name"
              maxLength={LIMITS.columnTitleMax}
              validate={validateColumnTitle}
              onSave={(title) => actions.renameColumn(column.id, title)}
            />
          </h2>
          <button
            type="button"
            className="icon-btn -mt-0.5 -mr-1 h-7 w-7"
            onClick={() => onRequestArchive(column.id)}
            aria-label={`Archive ${column.title}`}
            title="Archive day"
          >
            <Icon name="archive" className="h-4 w-4" />
          </button>
        </div>

        <dl className="mt-2.5 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/70 px-2.5 py-1.5 dark:bg-night/60">
            <dt className="text-[10px] font-bold tracking-wider text-ink-soft uppercase dark:text-slate-400">
              Scheduled
            </dt>
            <dd
              className="text-sm font-semibold tabular-nums"
              aria-label={formatDurationLong(totalDuration)}
            >
              {formatDuration(totalDuration)}
            </dd>
          </div>
          <div className="rounded-xl bg-white/70 px-2.5 py-1.5 dark:bg-night/60">
            <dt className="text-[10px] font-bold tracking-wider text-ink-soft uppercase dark:text-slate-400">
              Est. cost
            </dt>
            <dd className="truncate text-sm font-semibold tabular-nums">
              {formatMoney(totalCost, currency)}
            </dd>
          </div>
        </dl>

        <div
          role="meter"
          aria-label={`${column.title} time load`}
          aria-valuemin={0}
          aria-valuemax={OVERPACKED_MINUTES}
          aria-valuenow={Math.min(totalDuration, OVERPACKED_MINUTES)}
          aria-valuetext={`${formatDurationLong(totalDuration)} of 12 hours`}
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-stone-300/60 dark:bg-slate-700"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${
              overpacked
                ? 'bg-red-600 dark:bg-red-400'
                : loadPct > 80
                  ? 'bg-amber-500'
                  : 'bg-teal-600 dark:bg-teal-400'
            }`}
            style={{ width: `${loadPct}%` }}
          />
        </div>

        {overpacked && (
          <p
            role="status"
            className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-red-100 px-2.5 py-1.5 text-xs font-semibold text-red-900 dark:bg-red-900/50 dark:text-red-100"
          >
            <Icon name="flame" className="h-4 w-4 shrink-0" />
            <span>
              Overpacked Day — {formatDuration(totalDuration - OVERPACKED_MINUTES)} over the 12h
              limit
            </span>
          </p>
        )}

        <p className="mt-2 text-xs text-ink-soft dark:text-slate-400">
          {filtered
            ? `Showing ${count} of ${pluralize(totalCount, 'activity', 'activities')}`
            : pluralize(totalCount, 'activity', 'activities')}
          {virtualized && (
            <span className="ml-1 rounded bg-stone-900/5 px-1 dark:bg-white/10">windowed</span>
          )}
        </p>
      </header>

      {/* ---------- card list ---------- */}
      <div
        ref={scrollRef}
        onScroll={virtualized ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
        data-column-scroll={column.id}
        className="min-h-[7rem] flex-1 overflow-y-auto px-3 pt-0.5"
      >
        {count === 0 ? (
          <div
            className={`flex h-28 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed text-center text-xs ${
              isDropTarget
                ? 'border-teal-600 text-teal-900 dark:border-teal-300 dark:text-teal-100'
                : 'border-stone-300 text-ink-soft dark:border-slate-600 dark:text-slate-400'
            }`}
          >
            <Icon name={filtered ? 'filter' : 'inbox'} className="h-5 w-5" />
            {filtered
              ? 'No activities match your filters.'
              : isDropTarget
                ? 'Drop to add here'
                : 'Nothing planned yet — drag a card here or add one.'}
          </div>
        ) : (
          <ul
            ref={listRef}
            aria-label={`${column.title} activities`}
            className="relative"
            style={{ height: count * CARD_ROW_HEIGHT }}
          >
            {rendered.map((activity, i) => {
              const index = start + i;
              return (
                <li
                  key={activity.id}
                  aria-posinset={index + 1}
                  aria-setsize={count}
                  className="absolute inset-x-0"
                  style={{ top: index * CARD_ROW_HEIGHT, height: CARD_ROW_HEIGHT - 10 }}
                >
                  <ActivityCard
                    activity={activity}
                    currency={currency}
                    describedBy={hintId}
                    onOpen={onOpen}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onKeyboardMove={onKeyboardMove}
                  />
                </li>
              );
            })}
            {isDropTarget && (
              <li
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 h-1 rounded-full bg-teal-600 shadow-[0_0_0_3px_rgb(13_148_136/0.2)] dark:bg-teal-300"
                style={{ top: dropIndex * CARD_ROW_HEIGHT - 6 }}
              />
            )}
          </ul>
        )}
      </div>

      <footer className="p-3">
        <button
          type="button"
          onClick={() => onAddActivity(column.id)}
          className="btn w-full rounded-2xl border border-dashed border-stone-300 text-ink-soft hover:border-teal-600 hover:bg-white hover:text-teal-800 dark:border-slate-600 dark:text-slate-300 dark:hover:border-teal-300 dark:hover:bg-night dark:hover:text-teal-200"
        >
          <Icon name="plus" /> Add activity
          <span className="sr-only"> to {column.title}</span>
        </button>
      </footer>
    </section>
  );
}

export default memo(DayColumn);
