import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import useFocusTrap from '../hooks/useFocusTrap.js';
import Icon from './Icons.jsx';

const SIZES = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' };

/**
 * Accessible dialog shell shared by ActivityDetailModal, ConflictModal and
 * ConfirmDialog: portal, backdrop, focus trap, ESC dismissal, labelled title.
 */
export default function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  size = 'md',
  role = 'dialog',
  initialFocusRef,
  icon,
  tone = 'default',
}) {
  const ref = useRef(null);
  const titleId = useId();
  const descId = useId();
  const backdropRef = useRef(null);
  useFocusTrap(ref, { onEscape: onClose, initialFocusRef });

  // Backdrop click closes (pointer convenience; keyboard users have ESC + the close button).
  useEffect(() => {
    const el = backdropRef.current;
    if (!el) return undefined;
    el.addEventListener('click', onClose);
    return () => el.removeEventListener('click', onClose);
  }, [onClose]);

  const iconTone =
    tone === 'danger'
      ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
      : tone === 'warning'
        ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'
        : 'bg-teal-100 text-teal-900 dark:bg-teal-900/50 dark:text-teal-100';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-stone-950/45 backdrop-blur-[2px]"
        aria-hidden="true"
      />
      <div
        ref={ref}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`animate-pop relative flex max-h-[92vh] w-full ${SIZES[size]} flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-paper shadow-2xl sm:rounded-3xl dark:border-slate-700 dark:bg-night-2`}
      >
        <header className="flex items-start gap-3 border-b border-stone-200/80 px-6 pt-5 pb-4 dark:border-slate-700">
          {icon && (
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconTone}`}
            >
              <Icon name={icon} className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-xl font-semibold tracking-tight">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-sm text-ink-soft dark:text-slate-300">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn -mr-2"
            aria-label="Close dialog"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200/80 bg-paper-2/50 px-6 py-4 dark:border-slate-700 dark:bg-night/40">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Suspense fallback shown while a lazily-loaded modal chunk downloads. */
export function ModalLoading({ label = 'Loading…' }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4">
      <div role="status" className="surface flex items-center gap-3 px-5 py-4 text-sm font-medium">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-700 border-t-transparent dark:border-teal-300 dark:border-t-transparent" />
        {label}
      </div>
    </div>,
    document.body,
  );
}
