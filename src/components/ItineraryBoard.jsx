import { Profiler, useCallback, useId, useMemo, useRef } from 'react';
import DayColumn from './DayColumn.jsx';
import Icon from './Icons.jsx';
import { useTripActions, useTripState } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import { onRenderCallback } from '../utils/profiler.js';
import {
  CARD_ROW_HEIGHT,
  computeColumnTotals,
  hasActiveFilters,
  mapVisibleIndexToFull,
  matchesFilters,
} from '../utils/helpers.js';

const sameItems = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Lays out the visible day columns and owns the cross-column interactions
 * (drop handling, keyboard moves). Derived per-column data is memoized, and
 * each column's card array is *reference-stable* when its contents did not
 * change — so React.memo(DayColumn) skips untouched columns when one card is
 * edited elsewhere.
 */
export default function ItineraryBoard({
  filters,
  currency,
  onOpenActivity,
  onAddActivity,
  onRequestDelete,
  onRequestArchive,
}) {
  const { data, hydrated } = useTripState();
  const actions = useTripActions();
  const { announce } = useToast();
  const hintId = useId();
  const listCache = useRef(new Map());

  const columnOrder = data?.trip.columnOrder;
  const columnsById = data?.columns;
  const activitiesById = data?.activities;

  const visibleColumns = useMemo(
    () =>
      columnOrder ? columnOrder.map((id) => columnsById[id]).filter((c) => c && !c.archived) : [],
    [columnOrder, columnsById],
  );

  /** Per-column derived view: filtered cards + rollups (useMemo selector). */
  const columnViews = useMemo(() => {
    if (!activitiesById) return [];
    const filtering = hasActiveFilters(filters);
    const nextCache = new Map();
    const views = visibleColumns.map((column) => {
      let list = [];
      for (const id of column.activityIds) {
        const a = activitiesById[id];
        if (a && (!filtering || matchesFilters(a, filters))) list.push(a);
      }
      const prev = listCache.current.get(column.id);
      if (prev && sameItems(prev, list)) list = prev; // keep identity -> memo hit
      nextCache.set(column.id, list);
      return {
        column,
        activities: list,
        totals: computeColumnTotals(column, activitiesById),
        filtering,
      };
    });
    listCache.current = nextCache;
    return views;
  }, [visibleColumns, activitiesById, filters]);

  /* ---------------- stable callbacks passed to memoized children ------- */
  const handleOpen = useCallback((id) => onOpenActivity(id, 'view'), [onOpenActivity]);
  const handleEdit = useCallback((id) => onOpenActivity(id, 'edit'), [onOpenActivity]);

  const focusCard = useCallback(
    (id) => {
      // Wait for the move to render, scroll its column so a windowed list
      // renders the card, then restore keyboard focus to it.
      requestAnimationFrame(() => {
        const s = actions.getState().data;
        const act = s.activities[id];
        if (!act) return;
        const index = s.columns[act.columnId].activityIds.indexOf(id);
        const scroller = document.querySelector(`[data-column-scroll="${act.columnId}"]`);
        if (scroller) {
          const top = index * CARD_ROW_HEIGHT;
          if (
            top < scroller.scrollTop ||
            top + CARD_ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight
          ) {
            scroller.scrollTop = Math.max(0, top - CARD_ROW_HEIGHT);
            scroller.dispatchEvent(new Event('scroll'));
          }
          scroller.closest('section')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        requestAnimationFrame(() => document.querySelector(`[data-card-focus="${id}"]`)?.focus());
      });
    },
    [actions],
  );

  const handleDrop = useCallback(
    (id, columnId, visibleIds, visibleIndex) => {
      const s = actions.getState().data;
      const target = s.columns[columnId];
      const act = s.activities[id];
      if (!target || !act) return;
      const fullIndex = mapVisibleIndexToFull(target.activityIds, visibleIds, visibleIndex);
      const fromTitle = s.columns[act.columnId]?.title;
      actions.moveActivity(id, columnId, fullIndex);
      const after = actions.getState().data.columns[columnId].activityIds.indexOf(id);
      announce(
        act.columnId === columnId
          ? `Moved "${act.title}" to position ${after + 1} in ${target.title}.`
          : `Moved "${act.title}" from ${fromTitle} to ${target.title}, position ${after + 1}.`,
      );
    },
    [actions, announce],
  );

  const handleKeyboardMove = useCallback(
    (id, direction) => {
      const s = actions.getState().data;
      const act = s.activities[id];
      if (!act) return;
      const cols = s.trip.columnOrder.map((cid) => s.columns[cid]).filter((c) => c && !c.archived);
      const colIndex = cols.findIndex((c) => c.id === act.columnId);
      const col = cols[colIndex];
      const index = col.activityIds.indexOf(id);

      if (direction === 'up' || direction === 'down') {
        const atEdge = direction === 'up' ? index === 0 : index === col.activityIds.length - 1;
        if (atEdge) {
          announce(
            `"${act.title}" is already ${direction === 'up' ? 'first' : 'last'} in ${col.title}.`,
          );
          return;
        }
        // toIndex is an insertion point measured before the card is removed.
        actions.moveActivity(id, col.id, direction === 'up' ? index - 1 : index + 2);
        announce(
          `Moved "${act.title}" to position ${index + (direction === 'up' ? 0 : 2)} of ${col.activityIds.length} in ${col.title}.`,
        );
      } else {
        const target = cols[colIndex + (direction === 'left' ? -1 : 1)];
        if (!target) {
          announce(`No day to the ${direction} of ${col.title}.`);
          return;
        }
        const toIndex = Math.min(index, target.activityIds.length);
        actions.moveActivity(id, target.id, toIndex);
        announce(`Moved "${act.title}" to ${target.title}, position ${toIndex + 1}.`);
      }
      focusCard(id);
    },
    [actions, announce, focusCard],
  );

  const handleAddDay = () => {
    const n = visibleColumns.filter((c) => /^Day \d+/.test(c.title)).length + 1;
    const title = `Day ${n}: New day`;
    actions.addColumn(title);
    announce(`Added ${title}. Activate its name to rename it.`);
    requestAnimationFrame(() =>
      document.getElementById('board-scroll')?.scrollTo({ left: 1e6, behavior: 'smooth' }),
    );
  };

  if (!hydrated) return <BoardSkeleton />;

  return (
    <div id="board-scroll" className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
      <p id={hintId} className="sr-only">
        Press Enter to open details, E to edit, Alt plus arrow keys to move between days or reorder,
        and Delete to remove. Cards can also be dragged with a mouse.
      </p>
      <div className="flex h-full items-start gap-4 px-4 pt-1 pb-5 sm:px-6">
        {columnViews.map(({ column, activities, totals, filtering }) => (
          // Per-column Profiler boundary: proves untouched columns don't re-render.
          <Profiler key={column.id} id={`DayColumn:${column.title}`} onRender={onRenderCallback}>
            <DayColumn
              column={column}
              activities={activities}
              totalDuration={totals.duration}
              totalCost={totals.cost}
              totalCount={totals.count}
              filtered={filtering}
              currency={currency}
              hintId={hintId}
              onOpen={handleOpen}
              onEdit={handleEdit}
              onDelete={onRequestDelete}
              onKeyboardMove={handleKeyboardMove}
              onDropActivity={handleDrop}
              onAddActivity={onAddActivity}
              onRequestArchive={onRequestArchive}
            />
          </Profiler>
        ))}

        <button
          type="button"
          onClick={handleAddDay}
          className="group flex h-40 w-[19rem] shrink-0 flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-stone-300 text-sm font-semibold text-ink-soft transition-colors hover:border-teal-600 hover:bg-white/60 hover:text-teal-800 dark:border-slate-600 dark:text-slate-300 dark:hover:border-teal-300 dark:hover:bg-night-2/60 dark:hover:text-teal-200"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm transition-transform group-hover:scale-110 dark:bg-night-3">
            <Icon name="plus" className="h-5 w-5" />
          </span>
          Add a day
        </button>

        {columnViews.length === 0 && (
          <div className="surface flex h-40 max-w-sm flex-col justify-center p-6 text-sm">
            <p className="font-display text-lg font-semibold">No active days</p>
            <p className="mt-1 text-ink-soft dark:text-slate-300">
              Add a day to start planning, or restore an archived one from the toolbar.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

const SKELETON_COLUMNS = [5, 3, 4, 2].map((n, c) => ({
  id: `skeleton-${c}`,
  cards: Array.from({ length: n }, (_, i) => `skeleton-${c}-${i}`),
}));

function BoardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading your itinerary"
      className="flex flex-1 gap-4 overflow-hidden px-4 pt-1 sm:px-6"
    >
      {SKELETON_COLUMNS.map(({ id, cards }) => (
        <div
          key={id}
          className="w-[19rem] shrink-0 rounded-3xl border border-stone-200/90 bg-paper-2/70 p-4 dark:border-slate-700/80 dark:bg-night-2/70"
        >
          <div className="skeleton h-5 w-2/3" />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="skeleton h-11" />
            <div className="skeleton h-11" />
          </div>
          <div className="skeleton mt-3 h-1.5" />
          <div className="mt-4 space-y-2.5">
            {cards.map((cardId) => (
              <div key={cardId} className="skeleton h-[108px] rounded-2xl" />
            ))}
          </div>
        </div>
      ))}
      <span className="sr-only">Loading your itinerary…</span>
    </div>
  );
}
