import './fold-button.css';
import type { ReactNode } from 'react';
import { ChevronIcon } from './icons.tsx';

interface FoldButtonProps {
  open: boolean;
  controls: string;
  className: string;
  onToggle: () => void;
  children: ReactNode;
}

export function FoldButton({ open, controls, className, onToggle, children }: FoldButtonProps) {
  return (
    <button
      type="button"
      className={`fold-btn ${className}`}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={onToggle}
    >
      {children}
      <ChevronIcon />
    </button>
  );
}
