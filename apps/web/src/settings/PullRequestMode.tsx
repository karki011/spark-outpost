import './pull-request-mode.css';
import { useRef } from 'react';
import { useSettingFocus } from './setting-focus.ts';
import type { Profile } from '@spark-outpost/contracts';
import { useProfileSetting } from './use-profile-setting.ts';

export const PULL_REQUEST_AUTOMATION = 'Pull request automation';

const modes = [
  ['Manual', 'Track activity without making changes.'],
  ['Assist me', 'Ask before pushing fixes or replying.'],
  ['Automatic', 'Push fixes and send enabled replies automatically.'],
] as const;
type Mode = (typeof modes)[number][0];

export function PullRequestMode({ profile }: { profile: Profile }) {
  const ref = useRef<HTMLFieldSetElement>(null);
  useSettingFocus(PULL_REQUEST_AUTOMATION, ref, ref);
  const current: Mode = !profile.prFollowUp
    ? 'Manual'
    : profile.prFollowUpAsk
      ? 'Assist me'
      : 'Automatic';
  const mode = useProfileSetting<Mode>(current, (next) =>
    next === 'Manual'
      ? { prFollowUp: false }
      : { prFollowUp: true, prFollowUpAsk: next === 'Assist me' },
  );
  return (
    <fieldset ref={ref} className="pr-modes">
      <legend>{PULL_REQUEST_AUTOMATION}</legend>
      <div>
        {modes.map(([name, description]) => (
          <button
            type="button"
            key={name}
            aria-pressed={mode.value === name}
            onClick={() => {
              if (mode.value !== name) mode.set(name);
            }}
          >
            <strong>{name}</strong>
            <small>{description}</small>
          </button>
        ))}
      </div>
      {mode.error && <p role="alert">{mode.error}</p>}
    </fieldset>
  );
}
