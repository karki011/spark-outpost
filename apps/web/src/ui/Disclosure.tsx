import { useId, useState, type ReactNode } from 'react';
import { ChevronIcon } from './icons.tsx';
import './disclosure.css';

interface DisclosureProps {
  title: string;
  summary?: ReactNode;
  actions?: ReactNode;
  attention?: boolean | string;
  className?: string;
  children: ReactNode;
}

export function Disclosure({
  title,
  summary,
  actions,
  attention = false,
  className,
  children,
}: DisclosureProps) {
  const bodyId = useId();
  const [open, setOpen] = useState(Boolean(attention));
  const [wanted, setWanted] = useState(attention);
  if (attention !== wanted) {
    setWanted(attention);
    if (attention) setOpen(true);
  }
  return (
    <section
      className={className ? `disclosure ${className}` : 'disclosure'}
      aria-label={title}
      data-open={open || undefined}
    >
      <div className="disclosure-head">
        <button
          type="button"
          className="disclosure-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((shown) => !shown)}
        >
          <ChevronIcon />
          <span className="disclosure-title">{title}</span>
          {summary != null && summary !== '' && (
            <span className="disclosure-summary">{summary}</span>
          )}
        </button>
        {actions && <div className="disclosure-actions">{actions}</div>}
      </div>
      <div id={bodyId} className="disclosure-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
