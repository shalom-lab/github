import { useEffect, useId, useRef } from "react";

export type ConfirmRequest = {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type Props = ConfirmRequest & {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  message,
  detail,
  confirmLabel = "继续",
  cancelLabel = "取消",
  danger = false,
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  if (!open) return null;
  return (
    <dialog ref={dialog} role="alertdialog" aria-labelledby={titleId} onCancel={onCancel}
      onClick={e => { if (e.target === dialog.current) onCancel(); }}>
      <div className="modal">
        <h2 id={titleId}>{title}</h2>
        <p>{message}</p>
        {detail && <pre>{detail}</pre>}
        <div className="actions">
          <button className="btn" onClick={onCancel}>{cancelLabel}</button>
          <button className={`btn ${danger ? "danger" : "primary"}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
