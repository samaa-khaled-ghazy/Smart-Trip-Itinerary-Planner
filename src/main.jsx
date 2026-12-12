import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { startMockWorker } from './mocks/browser.js';

// Start the MSW "sync server" in parallel with the first render; the sync
// engine awaits this promise before sending anything, while the UI hydrates
// from IndexedDB immediately (offline-first).
const mockReady = startMockWorker();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App mockReady={mockReady} />
  </StrictMode>,
);
