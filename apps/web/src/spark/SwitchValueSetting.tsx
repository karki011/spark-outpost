import { useId, type ReactNode } from 'react';
import { Switch } from '../ui/Switch.tsx';
import { SettingRow } from '../settings/SettingRow.tsx';
import type { DocTarget } from '../ui/DocLink.tsx';
import type { TipContent } from '../ui/Tooltip.tsx';

interface SwitchValueSettingProps {
  label: string;
  info: TipContent;
  doc?: DocTarget;
  hint: string;
  inline?: boolean;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: (hintId: string) => ReactNode;
}

export function SwitchValueSetting({
  label,
  info,
  doc,
  hint,
  inline = false,
  on,
  onToggle,
  children,
}: SwitchValueSettingProps) {
  const switchId = useId();
  const hintId = useId();
  return (
    <SettingRow
      label={label}
      controlId={switchId}
      info={info}
      doc={doc}
      inline={inline}
      hint={hint}
      hintId={hintId}
    >
      <span className="spark-value">
        {on && children(hintId)}
        <Switch id={switchId} label={label} checked={on} describedBy={hintId} onChange={onToggle} />
      </span>
    </SettingRow>
  );
}
