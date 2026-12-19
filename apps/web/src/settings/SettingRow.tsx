import './setting-row.css';
import { use, useRef, type ReactNode } from 'react';
import type { DocTarget } from '../ui/DocLink.tsx';
import { InfoTip } from '../ui/InfoTip.tsx';
import type { TipContent } from '../ui/Tooltip.tsx';
import { useSettingFocus } from './setting-focus.ts';
import { CompactHelp, RowHelp } from './RowHelp.tsx';

interface SettingRowProps {
  label: string;
  controlId?: string;
  info?: TipContent;
  doc?: DocTarget | undefined;
  hint: string;
  inline?: boolean;
  hintId: string;
  disabled?: boolean;
  standsFor?: readonly string[] | undefined;
  children: ReactNode;
}

export function SettingRow({
  label,
  controlId,
  info,
  doc,
  hint,
  inline = false,
  hintId,
  disabled = false,
  standsFor,
  children,
}: SettingRowProps) {
  const row = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLDivElement>(null);
  useSettingFocus(label, row, control, standsFor);
  const compact = use(CompactHelp) && !inline && !disabled;
  return (
    <div ref={row} className="set-row" data-disabled={disabled || undefined}>
      <div className="set-row-head">
        {controlId ? (
          <label className="set-row-label" htmlFor={controlId}>
            {label}
          </label>
        ) : (
          <span className="set-row-label">{label}</span>
        )}
        {compact || doc ? (
          <RowHelp topic={label} text={info} doc={doc} hint={compact ? hint : undefined} />
        ) : (
          info && <InfoTip topic={label} text={info} />
        )}
      </div>
      <div ref={control} className="set-row-control">
        {children}
      </div>
      <p id={hintId} className={compact ? 'sr-only' : 'set-hint set-row-hint'} aria-live="polite">
        {hint}
      </p>
    </div>
  );
}
