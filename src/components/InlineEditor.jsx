import { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icons.jsx';

/**
 * Click-to-edit text. Enter / blur saves, Escape cancels.
 * `validate(value)` returns an error string or null; `onSave(value)` commits.
 */
export default function InlineEditor({
  value,
  onSave,
  validate,
  label,
  type = 'text',
  displayValue,
  className = '',
  inputClassName = '',
  maxLength,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const buttonRef = useRef(null);
  const errorId = useId();
  const returnFocus = useRef(false);

  useEffect(() => {
    if (editing) inputRef.current?.select();
    else if (returnFocus.current) {
      returnFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const start = () => {
    setDraft(String(value));
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    returnFocus.current = true;
    setEditing(false);
    setError(null);
  };

  const commit = () => {
    const next = type === 'number' ? draft.trim() : draft.trim();
    const err = validate ? validate(next) : null;
    if (err) {
      setError(err);
      inputRef.current?.focus();
      return;
    }
    returnFocus.current = true;
    setEditing(false);
    if (String(next) !== String(value)) onSave(type === 'number' ? Number(next) : next);
  };

  if (!editing) {
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={start}
        className={`group inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg px-1 -mx-1 text-left hover:bg-stone-900/5 dark:hover:bg-white/10 ${className}`}
        aria-label={`${label}: ${displayValue ?? value}. Activate to edit.`}
      >
        <span className="truncate">{displayValue ?? value}</span>
        <Icon
          name="edit"
          className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70"
        />
      </button>
    );
  }

  return (
    <span className="relative block min-w-0">
      <input
        ref={inputRef}
        type={type}
        value={draft}
        maxLength={maxLength}
        min={type === 'number' ? 0 : undefined}
        step={type === 'number' ? 'any' : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        }}
        onBlur={() => (error ? cancel() : commit())}
        aria-label={label}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`field py-1 ${inputClassName}`}
      />
      {error && (
        <span
          id={errorId}
          role="alert"
          className="mt-1 block text-xs font-medium text-red-700 dark:text-red-300"
        >
          {error}
        </span>
      )}
    </span>
  );
}
