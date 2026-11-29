import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  message: string;
  actions?: ToastAction[];
}

const ToastContext = createContext<(t: ToastInput) => void>(() => {});

/** `const toast = useToast(); toast({ message, actions })`. One toast at a time; a new one replaces it. */
export function useToast() {
  return useContext(ToastContext);
}

/**
 * Hosts the one toast of the app shell (DESIGN.md section 8): a message with the actions that
 * make sense right after it ("Urungkan"), visible 5 seconds. Pressing an action also closes it.
 * A new message restarts the 5 seconds (it has its own `key`).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastInput & { id: number }) | null>(null);
  const show = useCallback((t: ToastInput) => setToast({ ...t, id: Date.now() }), []);
  const close = useCallback(() => setToast(null), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && <ToastView key={toast.id} message={toast.message} actions={toast.actions ?? []} onClose={close} />}
    </ToastContext.Provider>
  );
}

function ToastView({
  message,
  actions,
  onClose,
  ms = 5000,
}: {
  message: string;
  actions: ToastAction[];
  onClose: () => void;
  ms?: number;
}) {
  useEffect(() => {
    const t = setTimeout(onClose, ms);
    return () => clearTimeout(t);
  }, [onClose, ms]);

  return (
    <div className="toast" role="status">
      <span className="toast-msg">{message}</span>
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          className="toast-btn"
          onClick={() => {
            a.onClick();
            onClose();
          }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
