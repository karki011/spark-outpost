import { useId } from 'react';
import { BoltIcon } from '../../ui/icons.tsx';
import { SwitchFace } from '../../ui/Switch.tsx';
import { FAST_HINT, FAST_LABEL } from './model-options.ts';

interface FastToggleProps {
  checked: boolean;
  onChange: (fast: boolean) => void;
}

export function FastToggle({ checked, onChange }: FastToggleProps) {
  const hintId = useId();
  return (
    <button
      type="button"
      className="mopt copt mfast"
      role="switch"
      aria-checked={checked}
      aria-label={FAST_LABEL}
      aria-describedby={hintId}
      onClick={() => onChange(!checked)}
    >
      <BoltIcon />
      <span className="mfast-text">
        <b>{FAST_LABEL}</b>
        <small id={hintId}>{FAST_HINT}</small>
      </span>
      <SwitchFace checked={checked} />
    </button>
  );
}
