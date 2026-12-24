import { useState } from 'react';
import { DEFAULT_HANDOFF_USD, handoffUsdSchema, type Profile } from '@spark-outpost/contracts';
import { useProfileSetting } from '../settings/use-profile-setting.ts';
import { SwitchValueSetting } from './SwitchValueSetting.tsx';

export const HANDOFF_LABEL = 'Suggest a fresh chat at';

export function HandoffSetting({ profile }: { profile: Profile }) {
  const setting = useProfileSetting(profile.handoffUsd, (handoffUsd) => ({ handoffUsd }));
  const [draft, setDraft] = useState<string | null>(null);
  const [last, setLast] = useState(profile.handoffUsd ?? DEFAULT_HANDOFF_USD);
  const amount = handoffUsdSchema.safeParse(Number(draft)).data;
  const invalid = draft !== null && amount === undefined;
  const commit = () => {
    if (amount === undefined) return;
    setDraft(null);
    if (amount !== setting.value) setting.set(amount);
  };
  return (
    <SwitchValueSetting
      label={HANDOFF_LABEL}
      info="When a pull request merges or the plan is complete, Spark offers a new chat with a summary. Keep going hides the suggestion until the chat cost doubles."
      doc={{ page: 'compaction', heading: 'start-a-fresh-chat' }}
      hint={
        invalid
          ? 'Enter $0.01 to $1,000,000, with up to two decimal places.'
          : (setting.error ?? 'Based on the cost of this chat in US dollars, including estimates.')
      }
      inline={invalid || Boolean(setting.error)}
      on={setting.value !== null}
      onToggle={(on) => {
        setDraft(null);
        if (setting.value !== null) setLast(setting.value);
        setting.set(on ? last : null);
      }}
    >
      {(hintId) => (
        <span className="spark-money">
          <span aria-hidden="true">$</span>
          <input
            className="inp spark-num"
            inputMode="decimal"
            aria-label="Fresh chat threshold in US dollars"
            aria-describedby={hintId}
            aria-invalid={invalid || undefined}
            value={draft ?? String(setting.value)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
              if (e.key === 'Escape') setDraft(null);
            }}
          />
        </span>
      )}
    </SwitchValueSetting>
  );
}
