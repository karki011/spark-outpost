import { useState } from 'react';
import { morningBriefTimeSchema } from '@spark-outpost/contracts';
import { useProfileSetting } from '../settings/use-profile-setting.ts';
import { SwitchValueSetting } from './SwitchValueSetting.tsx';

export const MORNING_BRIEF_LABEL = 'Morning brief';

const INFO = {
  items: [
    { label: 'What', text: 'Spark refreshes your tickets and writes a brief on Home.' },
    { label: 'When', text: 'Each morning after this time, in this computer’s time zone.' },
    { label: 'Needs', text: 'The app running. Spark checks every 10 minutes.' },
  ],
  footer: 'No brief when nothing changed since the last one.',
};

interface MorningBriefSettingProps {
  enabled: boolean;
  time: string;
}

export function MorningBriefSetting({ enabled, time }: MorningBriefSettingProps) {
  const on = useProfileSetting(enabled, (value) => ({ morningBrief: value }));
  const at = useProfileSetting(time, (value) => ({ morningBriefTime: value }));
  const [draft, setDraft] = useState(time);
  const hint =
    on.error ??
    at.error ??
    (on.value ? 'Spark writes a brief on Home each morning.' : 'No brief each morning.');
  return (
    <SwitchValueSetting
      label={MORNING_BRIEF_LABEL}
      info={INFO}
      inline={Boolean(on.error || at.error)}
      hint={hint}
      on={on.value}
      onToggle={on.set}
    >
      {(hintId) => (
        <input
          type="time"
          className="inp spark-time"
          aria-label="Morning brief time"
          aria-describedby={hintId}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            const parsed = morningBriefTimeSchema.safeParse(event.target.value);
            if (parsed.success && parsed.data !== at.value) at.set(parsed.data);
          }}
        />
      )}
    </SwitchValueSetting>
  );
}
