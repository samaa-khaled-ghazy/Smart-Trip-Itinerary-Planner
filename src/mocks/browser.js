import { setupWorker } from 'msw/browser';
import { handlers } from './handlers.js';

export const worker = setupWorker(...handlers);

/**
 * Starts the mock API. Resolves even if the service worker can't register
 * (e.g. unsupported browser) — the app is offline-first, so in that case
 * mutations simply stay queued locally.
 */
export async function startMockWorker() {
  try {
    await worker.start({
      serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
      onUnhandledRequest: 'bypass',
      quiet: true,
    });
    return true;
  } catch (err) {
    console.warn('[msw] Mock API unavailable — running fully offline.', err);
    return false;
  }
}
