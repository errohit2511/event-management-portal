import { useEffect, type ReactNode } from "react";

// Shared UI pieces so every page shows loading, empty, success and
// confirmation states the same clean way.

export function Loading({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="state-box" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-box empty">
      <span className="empty-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 9h18M8 4v5" />
        </svg>
      </span>
      <strong>{title}</strong>
      {hint && <span className="muted">{hint}</span>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function SuccessAlert({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="alert success" role="status">
      {message}
    </div>
  );
}

export function ErrorAlert({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="alert error" role="alert">
      {message}
    </div>
  );
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

// In-app confirmation dialog (instead of window.confirm) so delete
// actions look and behave like the rest of the product.
export function ConfirmDialog({
  state,
  busy,
  onCancel,
}: {
  state: ConfirmState | null;
  busy: boolean;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, onCancel]);

  if (!state) return null;
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-label={state.title}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{state.title}</h3>
        <p className="muted">{state.message}</p>
        <div className="modal-actions">
          <button onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className={state.danger ? "danger-solid" : "primary"}
            onClick={state.onConfirm}
            disabled={busy}
          >
            {busy ? "Please wait..." : state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="skeleton-grid" role="status" aria-label="Loading events">
      {[0, 1, 2].map((i) => (
        <div className="skeleton-card" key={i}>
          <div className="skeleton-block" style={{ aspectRatio: "16 / 9" }} />
          <div style={{ padding: 20, display: "grid", gap: 10 }}>
            <div className="skeleton-block" style={{ height: 14, width: "45%", borderRadius: 6 }} />
            <div className="skeleton-block" style={{ height: 20, width: "80%", borderRadius: 6 }} />
            <div className="skeleton-block" style={{ height: 14, width: "100%", borderRadius: 6 }} />
            <div className="skeleton-block" style={{ height: 14, width: "65%", borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
