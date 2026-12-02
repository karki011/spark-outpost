import { useId, useState, type ReactNode } from 'react';
import { ChevronIcon } from '../ui/icons.tsx';

interface FoldRowProps {
  title: string;
  preview: string;
  initiallyOpen: boolean;
  children: ReactNode;
}

export function FoldRow({ title, preview, initiallyOpen, children }: FoldRowProps) {
  const [open, setOpen] = useState(initiallyOpen);
  const bodyId = useId();
  return (
    <div className={open ? 'wf-fold open' : 'wf-fold'}>
      <button
        type="button"
        className="wf-fold-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
      >
        <ChevronIcon />
        <span>
          <b>{title}</b>
          <small>{preview}</small>
        </span>
      </button>
      {open && (
        <div id={bodyId} className="wf-fold-body" role="group" aria-label={title}>
          {children}
        </div>
      )}
    </div>
  );
}
