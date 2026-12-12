import { memo, useEffect, useRef, useState } from 'react';
import Icon from './Icons.jsx';
import {
  formatDuration,
  formatDurationLong,
  formatMoney,
  tagStyle,
  TAG_DOTS,
} from '../utils/helpers.js';

export const DRAG_MIME = 'application/x-stp-activity';

/**
 * One activity card. Wrapped in React.memo: it only re-renders when its own
 * `activity` object, the display currency or one of the (stable, useCallback)
 * handlers change — editing a sibling card or typing in the search box does
 * not re-render it.
 *
 * Keyboard: Enter opens details · Alt+←/→ moves to previous/next day ·
 * Alt+↑/↓ reorders · Delete removes (with confirmation).
 */
function ActivityCard({
  activity,
  currency,
  onOpen,
  onEdit,
  onDelete,
  onKeyboardMove,
  describedBy,
}) {
  const [dragging, setDragging] = useState(false);
  const ref = useRef(null);
  const { id, title } = activity;

  // Native HTML5 drag listeners (attached via ref; cleaned up on unmount).
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onDragStart = (e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(DRAG_MIME, id);
      e.dataTransfer.setData('text/plain', title);
      setDragging(true);
    };
    const onDragEnd = () => setDragging(false);
    el.addEventListener('dragstart', onDragStart);
    el.addEventListener('dragend', onDragEnd);
    return () => {
      el.removeEventListener('dragstart', onDragStart);
      el.removeEventListener('dragend', onDragEnd);
    };
  }, [id, title]);
  const accent = TAG_DOTS[activity.tags[0]] ?? 'bg-stone-400';

  const handleKeyDown = (e) => {
    if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      onKeyboardMove(activity.id, e.key.replace('Arrow', '').toLowerCase());
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      onDelete(activity.id);
    } else if (e.key === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      onEdit(activity.id);
    }
  };

  const summary = `${activity.title}. ${formatDurationLong(activity.duration)}, ${formatMoney(
    activity.cost,
    currency,
  )}${activity.tags.length ? `, tags: ${activity.tags.join(', ')}` : ''}.`;

  return (
    <article
      draggable
      data-activity-id={activity.id}
      ref={ref}
      aria-roledescription="draggable activity card"
      className={`group relative flex h-[108px] cursor-grab overflow-hidden rounded-2xl border bg-white shadow-[0_1px_2px_rgb(28_25_23/0.06)] transition-[box-shadow,transform,opacity] hover:-translate-y-px hover:shadow-md focus-within:ring-2 focus-within:ring-teal-600/60 active:cursor-grabbing dark:bg-night-3 dark:focus-within:ring-teal-300/60 ${
        dragging
          ? 'border-dashed border-teal-600 opacity-50 dark:border-teal-300'
          : 'border-stone-200 dark:border-slate-700'
      }`}
    >
      <span aria-hidden="true" className={`w-1.5 shrink-0 ${accent}`} />
      <div className="flex min-w-0 flex-1 flex-col justify-between py-2.5 pr-2 pl-3">
        <div className="flex items-start gap-1">
          <button
            type="button"
            data-card-focus={activity.id}
            onClick={() => onOpen(activity.id)}
            onKeyDown={handleKeyDown}
            aria-label={summary}
            aria-describedby={describedBy}
            className="min-w-0 flex-1 truncate rounded text-left text-[0.92rem] leading-snug font-semibold text-ink focus:outline-none dark:text-slate-50"
          >
            {activity.title}
          </button>
          <div className="-mt-1 -mr-1 flex shrink-0 opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <button
              type="button"
              className="icon-btn h-7 w-7"
              onClick={() => onEdit(activity.id)}
              aria-label={`Edit ${activity.title}`}
            >
              <Icon name="edit" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="icon-btn h-7 w-7 hover:text-red-700 dark:hover:text-red-300"
              onClick={() => onDelete(activity.id)}
              aria-label={`Delete ${activity.title}`}
            >
              <Icon name="trash" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-medium text-ink-soft dark:text-slate-300">
          <span className="inline-flex items-center gap-1">
            <Icon name="clock" className="h-3.5 w-3.5" />
            {formatDuration(activity.duration)}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Icon name="wallet" className="h-3.5 w-3.5" />
            {formatMoney(activity.cost, currency)}
          </span>
        </div>

        <div className="flex h-5 items-center gap-1 overflow-hidden">
          {activity.tags.length === 0 ? (
            <span className="text-[11px] text-ink-soft italic dark:text-slate-400">
              No category
            </span>
          ) : (
            activity.tags.map((t) => (
              <span
                key={t}
                className={`rounded-md px-1.5 py-0.5 text-[11px] leading-none font-semibold ${tagStyle(t)}`}
              >
                {t}
              </span>
            ))
          )}
          {activity.notes && (
            <span
              className="ml-auto truncate pl-1 text-[11px] text-ink-soft dark:text-slate-400"
              title={activity.notes}
            >
              {activity.notes}
            </span>
          )}
        </div>
      </div>
      <span
        aria-hidden="true"
        className="flex items-center pr-1.5 text-stone-300 dark:text-slate-600"
      >
        <Icon name="grip" className="h-4 w-4" />
      </span>
    </article>
  );
}

export default memo(ActivityCard);
