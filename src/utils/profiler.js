/**
 * Collects <React.Profiler> commit timings so they can be exported as JSON
 * (docs/ performance analysis). Works in `npm run dev`; production builds
 * strip profiling unless built with the react-dom/profiling alias.
 */
const MAX_SAMPLES = 5000;
let samples = [];

export function onRenderCallback(id, phase, actualDuration, baseDuration, startTime, commitTime) {
  samples.push({ id, phase, actualDuration, baseDuration, startTime, commitTime });
  if (samples.length > MAX_SAMPLES) samples = samples.slice(-MAX_SAMPLES);
}

export function getProfileSummary() {
  if (!samples.length) return { commits: 0, avg: 0, max: 0 };
  let total = 0;
  let max = 0;
  for (const s of samples) {
    total += s.actualDuration;
    if (s.actualDuration > max) max = s.actualDuration;
  }
  return { commits: samples.length, avg: total / samples.length, max };
}

export const getProfileSamples = () => samples.slice();

export function resetProfile() {
  samples = [];
}

export function downloadProfile() {
  const blob = new Blob(
    [
      JSON.stringify(
        { exportedAt: new Date().toISOString(), summary: getProfileSummary(), samples },
        null,
        2,
      ),
    ],
    { type: 'application/json' },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `react-profile-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (typeof window !== 'undefined') {
  window.__stpProfiler = { getProfileSamples, getProfileSummary, resetProfile };
}
