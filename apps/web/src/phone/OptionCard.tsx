import { useState, type ReactNode } from 'react';
import { ChevronIcon } from '../ui/icons.tsx';
import './phone-reach.css';

interface OptionCardProps {
  title: string;
  description: string;
  defaultOpen: boolean;
  expand?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}

export function OptionCard({
  title,
  description,
  defaultOpen,
  expand = false,
  bodyClassName,
  children,
}: OptionCardProps) {
  const [open, setOpen] = useState(defaultOpen || expand);
  const [expanded, setExpanded] = useState(expand);
  if (expand !== expanded) {
    setExpanded(expand);
    if (expand) setOpen(true);
  }
  const bodyClass = bodyClassName ? `ph-option-body ${bodyClassName}` : 'ph-option-body';
  return (
    <details
      className="ph-card ph-option"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <ChevronIcon />
        <h3 className="ph-option-title">{title}</h3>
        <span className="ph-option-lede">{description}</span>
      </summary>
      <div className={bodyClass}>{children}</div>
    </details>
  );
}
