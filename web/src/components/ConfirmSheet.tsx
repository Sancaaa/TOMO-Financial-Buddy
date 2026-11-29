import { useState, type ReactNode } from "react";
import { Sheet } from "./Sheet";

/**
 * Asks before a destructive action (DESIGN.md section 11). The destructive button is an outline
 * in the danger colour, "Batal" is the easy way out. `onConfirm` may be async; the sheet closes
 * when it finishes.
 */
export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => unknown;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="muted">{message}</p>
      <div className="row">
        <button className="btn" onClick={onClose} disabled={busy}>Batal</button>
        <button
          className="btn btn-danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              onClose();
            }
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  );
}

/** A button that opens a ConfirmSheet first. Use for every delete / unlink in a list or card. */
export function ConfirmButton({
  children,
  className = "btn btn-sm btn-danger",
  title,
  message,
  confirmLabel,
  onConfirm,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => unknown;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <ConfirmSheet
          title={title}
          message={message}
          confirmLabel={confirmLabel}
          onConfirm={onConfirm}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
