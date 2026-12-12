import { useEffect, useId, useState } from 'react';
import Icon from './Icons.jsx';
import { useTripActions, useTripState } from '../context/TripProvider.jsx';
import { useToast } from './Toast.jsx';
import {
  FAIL_MODES,
  getMockConfig,
  setMockConfig,
  simulateRemoteEdit,
  subscribeMockConfig,
} from '../mocks/handlers.js';
import { isSimulatedOffline, setSimulatedOffline } from '../services/api.js';
import { storageBackend } from '../services/storage.js';
import { downloadProfile, getProfileSummary, resetProfile } from '../utils/profiler.js';

/**
 * Developer controls used for the demo / defense:
 * MSW latency + failure injection, offline simulation, a "teammate edit"
 * to provoke a 409, the 500+ activity seeder and the profiler export.
 */
export default function DevPanel({ onClose, onRequestSeed, onRequestReset, onCrash }) {
  const { data, pendingQueue } = useTripState();
  const actions = useTripActions();
  const { toast } = useToast();
  const [config, setConfig] = useState(getMockConfig);
  const [offline, setOffline] = useState(isSimulatedOffline);
  const [profile, setProfile] = useState(getProfileSummary);
  const ids = { latency: useId(), fail: useId(), offline: useId() };

  // External store subscription (MSW config can change itself, e.g. "*-once" modes).
  useEffect(() => subscribeMockConfig(setConfig), []);

  // Refresh profiler numbers while the panel is open.
  useEffect(() => {
    const timer = setInterval(() => setProfile(getProfileSummary()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pending = pendingQueue.filter((m) => !m.done);

  const teammateEdit = () => {
    const list = Object.values(data.activities).filter((a) => !data.columns[a.columnId]?.archived);
    if (!list.length) return;
    const target = list[Math.floor(Math.random() * list.length)];
    simulateRemoteEdit('activity', target);
    toast({
      type: 'info',
      title: 'Sara edited a card on the server',
      message: `"${target.title}" changed remotely. Edit it now to trigger a 409 conflict, or wait for the next background sync (Last-Write-Wins).`,
      duration: 9000,
    });
  };

  return (
    <section
      id="dev-panel"
      aria-label="Developer tools"
      className="surface animate-pop mt-3 grid gap-5 p-5 text-sm md:grid-cols-2 xl:grid-cols-4"
    >
      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold">Mock server (MSW)</h2>
        <div>
          <label htmlFor={ids.latency} className="label">
            Latency: {config.latency} ms
          </label>
          <input
            id={ids.latency}
            type="range"
            min="0"
            max="3000"
            step="100"
            value={config.latency}
            onChange={(e) => setMockConfig({ latency: Number(e.target.value) })}
            className="w-full accent-teal-700"
          />
        </div>
        <div>
          <label htmlFor={ids.fail} className="label">
            Failure injection
          </label>
          <select
            id={ids.fail}
            className="field"
            value={config.failMode}
            onChange={(e) => setMockConfig({ failMode: e.target.value })}
          >
            {Object.entries(FAIL_MODES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold">Network & sync</h2>
        <div className="flex items-center gap-2">
          <input
            id={ids.offline}
            type="checkbox"
            checked={offline}
            onChange={(e) => {
              setOffline(e.target.checked);
              setSimulatedOffline(e.target.checked);
            }}
            className="h-4 w-4 accent-teal-700"
          />
          <label htmlFor={ids.offline}>Simulate offline</label>
        </div>
        <button type="button" className="btn-outline w-full" onClick={teammateEdit}>
          Simulate teammate edit
        </button>
        <button type="button" className="btn-outline w-full" onClick={() => actions.syncNow()}>
          <Icon name="sync" /> Sync now
        </button>
        <p className="text-xs text-ink-soft dark:text-slate-300">
          Storage: <strong>{storageBackend}</strong> · Queue: <strong>{pending.length}</strong>
        </p>
        {pending.length > 0 && (
          <ul className="max-h-20 overflow-y-auto text-xs text-ink-soft dark:text-slate-300">
            {pending.slice(0, 6).map((m) => (
              <li key={m.id} className="truncate">
                {m.op} {m.entity} · {m.label}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold">Data</h2>
        <button type="button" className="btn-outline w-full" onClick={onRequestSeed}>
          Seed 520 activities
        </button>
        <button type="button" className="btn-outline w-full" onClick={onRequestReset}>
          Reset to starter trip
        </button>
        <button type="button" className="btn-outline w-full" onClick={onCrash}>
          Trigger render error
        </button>
      </div>

      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold">React Profiler</h2>
        <p className="text-xs text-ink-soft dark:text-slate-300">
          {profile.commits} commits recorded · avg {profile.avg.toFixed(2)} ms · max{' '}
          {profile.max.toFixed(2)} ms
        </p>
        <button type="button" className="btn-outline w-full" onClick={downloadProfile}>
          Export profile JSON
        </button>
        <button
          type="button"
          className="btn-ghost w-full"
          onClick={() => {
            resetProfile();
            setProfile(getProfileSummary());
          }}
        >
          Clear samples
        </button>
        <button type="button" className="btn-ghost w-full" onClick={onClose}>
          Close dev tools
        </button>
      </div>
    </section>
  );
}
