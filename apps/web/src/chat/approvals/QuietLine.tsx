import './quiet-line.css';
import { useId, useState, type ReactNode } from 'react';
import { FoldButton } from '../../ui/FoldButton.tsx';

interface QuietLineProps {
  icon: ReactNode;
  summary: ReactNode;
  folded: ReactNode;
  actions?: ReactNode;
  status?: boolean;
  className?: string;
}

export function QuietLine({
  icon,
  summary,
  folded,
  actions,
  status = false,
  className,
}: QuietLineProps) {
  const [open, setOpen] = useState(false);
  const foldId = useId();
  return (
    <div className={className ? `quiet-block ${className}` : 'quiet-block'}>
      <div className="quiet-line">
        <span className="quiet-ic" aria-hidden="true">
          {icon}
        </span>
        <p className="quiet-sum" role={status ? 'status' : undefined}>
          {summary}
        </p>
        {actions && <div className="quiet-acts">{actions}</div>}
        {folded && (
          <FoldButton
            open={open}
            controls={foldId}
            className="quiet-fold-btn"
            onToggle={() => setOpen(!open)}
          >
            Files
          </FoldButton>
        )}
      </div>
      {folded && open && (
        <div id={foldId} className="quiet-fold">
          {folded}
        </div>
      )}
    </div>
  );
}
