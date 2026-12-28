import { cloneElement, type ReactElement, type ReactNode, useEffect, useId, useRef } from 'react';

type Control = ReactElement<{ id?: string; 'aria-describedby'?: string | undefined }>;

export function Field({ label, hint, children }: { label: string; hint?: string; children: Control }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'warning' | 'good'; children: ReactNode }) {
  const mark = { error: '✕', warning: '!', good: '✓' }[kind];
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="mark" aria-hidden="true">{mark}</span>
      <div>{children}</div>
    </div>
  );
}

export function TableBox({ children, label }: { children: ReactNode; label: string }) {
  return (
    // Focusable so that a table wider than the screen can be scrolled with the keyboard.
    <div className="table-box" tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose}>
      <header>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="quiet" onClick={() => ref.current?.close()} aria-label="Close">✕</button>
      </header>
      {children}
    </dialog>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>
        {((page - 1) * pageSize + 1).toLocaleString('en-US')}–{Math.min(page * pageSize, total).toLocaleString('en-US')} of {total.toLocaleString('en-US')}
      </span>
      <button type="button" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
