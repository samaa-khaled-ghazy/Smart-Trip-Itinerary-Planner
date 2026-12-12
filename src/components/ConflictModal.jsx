import { useRef } from 'react';
import Modal from './Modal.jsx';
import Icon from './Icons.jsx';
import { useTripState } from '../context/TripProvider.jsx';
import { formatDuration, formatMoney } from '../utils/helpers.js';

/**
 * Shown when the sync server answers 409 (version mismatch).
 * Compares the local draft with the server copy field by field and lets the
 * user keep theirs (rebased on the server version) or adopt the server's.
 */
export default function ConflictModal({ conflict, currency, onResolve, onDismiss }) {
  const { data } = useTripState();
  const keepRef = useRef(null);
  const { entity, local, server, label } = conflict;

  const dayName = (id) => data.columns[id]?.title ?? (id ? 'Unknown day' : '—');
  const FIELDS = {
    activity: [
      ['title', 'Title', (v) => v],
      ['notes', 'Notes', (v) => v || '—'],
      ['duration', 'Duration', (v) => formatDuration(v)],
      ['cost', 'Estimated cost', (v) => formatMoney(v, currency)],
      ['tags', 'Categories', (v) => (v?.length ? v.join(', ') : '—')],
      ['columnId', 'Day assignment', dayName],
    ],
    column: [
      ['title', 'Day name', (v) => v],
      ['archived', 'Archived', (v) => (v ? 'Yes' : 'No')],
      ['activityIds', 'Cards', (v) => `${v?.length ?? 0} cards`],
    ],
    trip: [
      ['name', 'Trip name', (v) => v],
      ['budget', 'Budget', (v) => formatMoney(v, currency)],
      ['columnOrder', 'Days', (v) => `${v?.length ?? 0} days`],
    ],
  }[entity];

  const rows = FIELDS.map(([key, name, fmt]) => ({
    key,
    name,
    mine: local ? fmt(local[key]) : 'Deleted locally',
    theirs: fmt(server[key]),
    differs: !local || JSON.stringify(local[key]) !== JSON.stringify(server[key]),
  }));
  const diffCount = rows.filter((r) => r.differs).length;

  return (
    <Modal
      size="lg"
      title="Sync conflict"
      description={`${label} — this item was changed on the server (v${server.version}) after you started editing. ${diffCount} field${diffCount === 1 ? '' : 's'} differ.`}
      onClose={onDismiss}
      icon="alert"
      tone="warning"
      initialFocusRef={keepRef}
      footer={
        <>
          <span className="mr-auto text-xs text-ink-soft dark:text-slate-400">
            Sync is paused until you choose.
          </span>
          <button type="button" className="btn-outline" onClick={() => onResolve('server')}>
            <Icon name="cloud" /> Use Server Version
          </button>
          <button
            ref={keepRef}
            type="button"
            className="btn-primary"
            onClick={() => onResolve('mine')}
          >
            <Icon name="edit" /> Keep My Version
          </button>
        </>
      }
    >
      <div className="overflow-x-auto rounded-2xl border border-stone-200 dark:border-slate-700">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Field-by-field comparison of your version and the server version
          </caption>
          <thead className="bg-paper-2 text-xs tracking-wide text-ink-soft uppercase dark:bg-night dark:text-slate-300">
            <tr>
              <th scope="col" className="px-4 py-2.5">
                Field
              </th>
              <th scope="col" className="px-4 py-2.5">
                My version
              </th>
              <th scope="col" className="px-4 py-2.5">
                Server version (v{server.version})
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.key}
                className={`border-t border-stone-200 dark:border-slate-700 ${r.differs ? 'bg-amber-50 dark:bg-amber-950/40' : ''}`}
              >
                <th scope="row" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                  {r.name}
                  {r.differs && (
                    <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 uppercase dark:bg-amber-800 dark:text-amber-50">
                      Changed
                    </span>
                  )}
                </th>
                <td
                  className={`px-4 py-2.5 ${r.differs ? 'font-semibold text-teal-900 dark:text-teal-200' : ''}`}
                >
                  {r.mine}
                </td>
                <td
                  className={`px-4 py-2.5 ${r.differs ? 'font-semibold text-amber-950 dark:text-amber-100' : ''}`}
                >
                  {r.theirs}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-soft dark:text-slate-300">
        <strong>Keep My Version</strong> re-sends your draft on top of v{server.version}.{' '}
        <strong>Use Server Version</strong> discards your pending change for this item.
      </p>
    </Modal>
  );
}
