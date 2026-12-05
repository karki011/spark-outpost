import { BoltIcon } from '../../ui/icons.tsx';
import { SwitchFace } from '../../ui/Switch.tsx';
import { FAST_SWITCH_LABEL } from './model-options.ts';

interface FastToggleProps {
  checked: boolean;
  onChange: (fast: boolean) => void;
}

export function FastToggle({ checked, onChange }: FastToggleProps) {
  return (
    <button
      type="button"
      className="mopt copt mfast"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <BoltIcon />
      <b className="mfast-text">{FAST_SWITCH_LABEL}</b>
      <SwitchFace checked={checked} />
    </button>
  );
}
