import { useRef } from 'react';
import Modal from './Modal.jsx';

/**
 * Confirms destructive actions (delete activity, archive day, reseed data).
 * Focus starts on "Cancel" so an accidental Enter never destroys data.
 */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);
  return (
    <Modal
      role="alertdialog"
      size="sm"
      title={title}
      description={message}
      onClose={onCancel}
      initialFocusRef={cancelRef}
      icon={tone === 'danger' ? 'trash' : 'alert'}
      tone={tone === 'danger' ? 'danger' : 'warning'}
      footer={
        <>
          <button ref={cancelRef} type="button" className="btn-outline" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === 'danger' ? 'btn-danger' : 'btn-primary'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-ink-soft dark:text-slate-300">
        This can be undone with Ctrl/⌘ + Z.
      </p>
    </Modal>
  );
}
