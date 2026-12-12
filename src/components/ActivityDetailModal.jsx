import { useEffect, useId, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import Icon from './Icons.jsx';
import { useTripActions, useTripState } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import { validateActivity, LIMITS } from '../utils/validators.js';
import {
  CATEGORY_TAGS,
  CURRENCIES,
  TAG_DOTS,
  formatDuration,
  formatMoney,
  tagStyle,
} from '../utils/helpers.js';

const DURATION_PRESETS = [30, 60, 90, 120, 180, 240];

function toDraft(activity, columnId) {
  return activity
    ? {
        title: activity.title,
        notes: activity.notes,
        duration: String(activity.duration),
        cost: String(activity.cost),
        tags: activity.tags,
        columnId: activity.columnId,
      }
    : { title: '', notes: '', duration: '60', cost: '0', tags: [], columnId };
}

/**
 * View / edit / create an activity (lazy-loaded chunk).
 * Local form state lives in useState — nothing touches global state until
 * the user saves, and then only through reducer actions.
 */
export default function ActivityDetailModal({
  mode: initialMode,
  activityId,
  defaultColumnId,
  currency,
  onClose,
  onRequestDelete,
}) {
  const { data } = useTripState();
  const actions = useTripActions();
  const { announce } = useToast();
  const activity = activityId ? data.activities[activityId] : null;
  const [mode, setMode] = useState(initialMode);
  const [draft, setDraft] = useState(() => toDraft(activity, defaultColumnId));
  const [errors, setErrors] = useState({});
  const titleRef = useRef(null);
  const editBtnRef = useRef(null);
  const formId = useId();
  const f = {
    title: useId(),
    notes: useId(),
    duration: useId(),
    cost: useId(),
    day: useId(),
  };

  // Card deleted (e.g. undo / server rollback) while the dialog is open.
  useEffect(() => {
    if (activityId && !activity) onClose();
  }, [activityId, activity, onClose]);

  const columns = data.trip.columnOrder
    .map((id) => data.columns[id])
    .filter((c) => c && !c.archived);
  if (activityId && !activity) return null;

  const set = (key) => (e) => {
    setDraft((d) => ({ ...d, [key]: e.target.value }));
    if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const toggleTag = (tag) =>
    setDraft((d) => ({
      ...d,
      tags: d.tags.includes(tag) ? d.tags.filter((t) => t !== tag) : [...d.tags, tag],
    }));

  const handleSubmit = (e) => {
    e.preventDefault();
    const { valid, errors: errs, value } = validateActivity(draft);
    if (!valid) {
      setErrors(errs);
      const first = ['title', 'notes', 'duration', 'cost'].find((k) => errs[k]);
      document.getElementById(f[first])?.focus();
      announce(
        `Please fix ${Object.keys(errs).length} field${Object.keys(errs).length > 1 ? 's' : ''}: ${Object.values(errs).join(' ')}`,
        'assertive',
      );
      return;
    }
    if (mode === 'create') {
      actions.addActivity(value, draft.columnId);
      announce(`Added "${value.title}" to ${data.columns[draft.columnId]?.title}.`);
    } else {
      actions.updateActivity(activity.id, { ...value, columnId: draft.columnId });
      announce(`Saved changes to "${value.title}".`);
    }
    onClose();
  };

  const fieldError = (key) =>
    errors[key] ? (
      <p id={`${f[key]}-err`} className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
        {errors[key]}
      </p>
    ) : null;

  const a11y = (key) => ({
    id: f[key],
    'aria-invalid': Boolean(errors[key]),
    'aria-describedby': errors[key] ? `${f[key]}-err` : undefined,
  });

  /* -------------------------------------------------------- view mode -- */
  if (mode === 'view') {
    const day = data.columns[activity.columnId];
    return (
      <Modal
        title={activity.title}
        description={`Planned for ${day?.title ?? 'an archived day'}`}
        onClose={onClose}
        icon="calendar"
        initialFocusRef={editBtnRef}
        footer={
          <>
            <button
              type="button"
              className="btn-ghost mr-auto text-red-700 hover:text-red-800 dark:text-red-300"
              onClick={() => {
                onClose();
                onRequestDelete(activity.id);
              }}
            >
              <Icon name="trash" /> Delete
            </button>
            <button type="button" className="btn-outline" onClick={onClose}>
              Close
            </button>
            <button
              ref={editBtnRef}
              type="button"
              className="btn-primary"
              onClick={() => setMode('edit')}
            >
              <Icon name="edit" /> Edit
            </button>
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white p-3 dark:bg-night">
            <dt className="label">Duration</dt>
            <dd className="font-display text-2xl font-semibold">
              {formatDuration(activity.duration)}
            </dd>
          </div>
          <div className="rounded-2xl bg-white p-3 dark:bg-night">
            <dt className="label">Estimated cost</dt>
            <dd className="font-display text-2xl font-semibold tabular-nums">
              {formatMoney(activity.cost, currency)}
            </dd>
            {currency !== 'EGP' && (
              <dd className="text-xs text-ink-soft dark:text-slate-300">
                {formatMoney(activity.cost, 'EGP')}
              </dd>
            )}
          </div>
          <div className="col-span-2">
            <dt className="label">Categories</dt>
            <dd className="flex flex-wrap gap-1.5">
              {activity.tags.length ? (
                activity.tags.map((t) => (
                  <span
                    key={t}
                    className={`rounded-lg px-2 py-1 text-xs font-semibold ${tagStyle(t)}`}
                  >
                    {t}
                  </span>
                ))
              ) : (
                <span className="text-sm text-ink-soft italic dark:text-slate-300">None</span>
              )}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="label">Notes</dt>
            <dd className="text-sm whitespace-pre-wrap">
              {activity.notes || (
                <span className="text-ink-soft italic dark:text-slate-300">No notes</span>
              )}
            </dd>
          </div>
          <div className="col-span-2 border-t border-stone-200 pt-3 text-xs text-ink-soft dark:border-slate-700 dark:text-slate-300">
            <dt className="sr-only">Sync metadata</dt>
            <dd>
              Version {activity.version} · last modified{' '}
              {new Date(activity.lastModifiedAt).toLocaleString()} ·{' '}
              <code className="break-all">{activity.id}</code>
            </dd>
          </div>
        </dl>
      </Modal>
    );
  }

  /* --------------------------------------------------- edit / create -- */
  const costNumber = Number(draft.cost);
  return (
    <Modal
      title={mode === 'create' ? 'New activity' : 'Edit activity'}
      description={
        mode === 'create' ? 'Add something to your itinerary.' : `Editing "${activity.title}"`
      }
      onClose={onClose}
      icon={mode === 'create' ? 'plus' : 'edit'}
      initialFocusRef={titleRef}
      footer={
        <>
          <span className="mr-auto hidden text-xs text-ink-soft sm:inline dark:text-slate-400">
            Esc to cancel
          </span>
          <button type="button" className="btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn-primary">
            {mode === 'create' ? 'Add activity' : 'Save changes'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor={f.title} className="label">
            Title <span aria-hidden="true">*</span>
          </label>
          <input
            ref={titleRef}
            {...a11y('title')}
            type="text"
            required
            maxLength={LIMITS.titleMax}
            value={draft.title}
            onChange={set('title')}
            placeholder="e.g. Pyramids of Giza"
            className="field"
          />
          {fieldError('title')}
        </div>

        <div>
          <label htmlFor={f.notes} className="label">
            Notes / description
          </label>
          <textarea
            {...a11y('notes')}
            rows={3}
            maxLength={LIMITS.notesMax}
            value={draft.notes}
            onChange={set('notes')}
            placeholder="Tickets, meeting points, reminders…"
            className="field resize-y"
          />
          {fieldError('notes')}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={f.duration} className="label">
              Duration (minutes) <span aria-hidden="true">*</span>
            </label>
            <input
              {...a11y('duration')}
              type="number"
              inputMode="numeric"
              min="0"
              step="5"
              required
              value={draft.duration}
              onChange={set('duration')}
              className="field"
            />
            <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="Duration presets">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, duration: String(m) }))}
                  aria-pressed={draft.duration === String(m)}
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                    draft.duration === String(m)
                      ? 'bg-teal-700 text-white dark:bg-teal-300 dark:text-night'
                      : 'bg-stone-900/5 text-ink-soft hover:bg-stone-900/10 dark:bg-white/10 dark:text-slate-200'
                  }`}
                >
                  {formatDuration(m)}
                </button>
              ))}
            </div>
            {fieldError('duration')}
          </div>
          <div>
            <label htmlFor={f.cost} className="label">
              Estimated cost (L.E.) <span aria-hidden="true">*</span>
            </label>
            <input
              {...a11y('cost')}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              required
              value={draft.cost}
              onChange={set('cost')}
              className="field"
            />
            {currency !== 'EGP' && !Number.isNaN(costNumber) && (
              <p className="mt-1 text-xs text-ink-soft dark:text-slate-300">
                ≈ {formatMoney(costNumber, currency)} at 1 {CURRENCIES[currency].label} ={' '}
                {CURRENCIES[currency].rate} L.E.
              </p>
            )}
            {fieldError('cost')}
          </div>
        </div>

        <fieldset>
          <legend className="label">Category tags</legend>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_TAGS.map((tag) => {
              const on = draft.tags.includes(tag);
              return (
                <label
                  key={tag}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal-600 ${
                    on
                      ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-300 dark:bg-teal-300 dark:text-night'
                      : 'border-stone-300 bg-white text-ink dark:border-slate-600 dark:bg-night dark:text-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() => toggleTag(tag)}
                  />
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${on ? 'bg-current' : TAG_DOTS[tag]}`}
                  />
                  {tag}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label htmlFor={f.day} className="label">
            Day
          </label>
          <select id={f.day} value={draft.columnId} onChange={set('columnId')} className="field">
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
      </form>
    </Modal>
  );
}
