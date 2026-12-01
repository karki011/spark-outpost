import { useId, type ReactNode } from 'react';
import { InfoTip } from '../ui/InfoTip.tsx';
import { Switch } from '../ui/Switch.tsx';

interface StartRowProps {
  label: string;
  switchLabel?: string;
  hint: string;
  tip?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  keepOpen?: boolean;
  children?: ReactNode;
}

export function StartRow(props: StartRowProps) {
  const { label, hint, tip, checked, onChange, keepOpen = false, children } = props;
  const id = useId();
  return (
    <li className="wf-start">
      <div className="wf-start-group" role="group" aria-label={label}>
        <div className="wf-trigger-head">
          <span>
            <b>{label}</b>
            <small id={`${id}-hint`} role={tip ? undefined : 'status'}>
              {hint}
            </small>
          </span>
          <span className="wf-start-ctl">
            {tip && <InfoTip topic={label} text={tip} textId={`${id}-tip`} />}
            <Switch
              label={props.switchLabel ?? label}
              checked={checked}
              describedBy={`${id}-hint${tip ? ` ${id}-tip` : ''}`}
              onChange={onChange}
            />
          </span>
        </div>
        {(checked || keepOpen) && children && <div className="wf-start-body">{children}</div>}
      </div>
    </li>
  );
}

interface FixedRowProps {
  label: string;
  hint: string;
  value: string;
}

export function FixedRow({ label, hint, value }: FixedRowProps) {
  return (
    <li className="wf-start">
      <div className="wf-trigger-head">
        <span>
          <b>{label}</b>
          <small>{hint}</small>
        </span>
        <span className="wf-start-value">{value}</span>
      </div>
    </li>
  );
}
