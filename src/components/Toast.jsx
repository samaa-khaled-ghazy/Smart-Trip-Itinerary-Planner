import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { uuid } from '../utils/helpers.js';

/**
 * Toast notifications + a screen-reader live announcer.
 *
 * `toast()` shows a visual message (errors use role="alert");
 * `announce()` writes to visually hidden aria-live regions — used for budget
 * warnings, filter result counts and drag-and-drop moves.
 */
const ToastContext = createContext(null);

const ICONS = {
  error: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"
    />
  ),
  success: <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />,
  info: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 16v-4m0-4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z"
    />
  ),
};

const TONES = {
  error:
    'border-red-200 bg-red-50 text-red-900 dark:border-red-400/40 dark:bg-red-950 dark:text-red-100',
  success:
    'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-400/40 dark:bg-emerald-950 dark:text-emerald-100',
  info: 'border-stone-200 bg-white text-ink dark:border-slate-600 dark:bg-night-2 dark:text-slate-100',
};

function ToastItem({ toast, onDismiss }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <li
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={`animate-toast-in pointer-events-auto flex w-full items-start gap-3 rounded-2xl border p-4 shadow-lg shadow-stone-900/10 ${TONES[toast.type]}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="mt-0.5 h-5 w-5 shrink-0"
      >
        {ICONS[toast.type]}
      </svg>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{toast.title}</p>
        {toast.message && <p className="mt-0.5 text-sm opacity-90">{toast.message}</p>}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="icon-btn -mt-1 -mr-1 h-7 w-7 text-current"
        aria-label="Dismiss notification"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="h-4 w-4"
        >
          <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </li>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [politeMsg, setPoliteMsg] = useState('');
  const [assertiveMsg, setAssertiveMsg] = useState('');
  const clearTimer = useRef(null);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback(({ type = 'info', title, message = '', duration = 5000 }) => {
    const id = uuid();
    setToasts((list) => [...list.slice(-3), { id, type, title, message, duration }]);
    return id;
  }, []);

  const announce = useCallback((message, politeness = 'polite') => {
    const set = politeness === 'assertive' ? setAssertiveMsg : setPoliteMsg;
    // Clear first so repeating the same sentence is announced again.
    set('');
    requestAnimationFrame(() => set(message));
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => {
      setPoliteMsg('');
      setAssertiveMsg('');
    }, 7000);
  }, []);

  useEffect(() => () => clearTimeout(clearTimer.current), []);

  const value = useMemo(() => ({ toast, announce, dismiss }), [toast, announce, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="live-polite">
        {politeMsg}
      </div>
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertiveMsg}
      </div>
      <section
        aria-label="Notifications"
        className="pointer-events-none fixed right-4 bottom-4 z-[60] w-[min(92vw,380px)]"
      >
        <ol className="flex flex-col gap-2">
          {toasts.map((t) => (
            <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
          ))}
        </ol>
      </section>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

export default ToastProvider;
