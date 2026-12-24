import { HandoffSetting } from './HandoffSetting.tsx';
import { SettingsGroup } from '../settings/SettingsGroup.tsx';
import { useId, useState } from 'react';
import { compactionThresholdError, reaskPercent, type Profile } from '@spark-outpost/contracts';
import { ProfileSwitchSetting } from '../settings/ProfileSwitchSetting.tsx';
import { SettingRow } from '../settings/SettingRow.tsx';
import { useProfileSetting } from '../settings/use-profile-setting.ts';
import { SwitchValueSetting } from './SwitchValueSetting.tsx';

export const WARN_LABEL = 'Warn at';
export const COMPACT_LABEL = 'Compact automatically at';
export const IDLE_COMPACT_LABEL = 'Compact idle conversations';
export const BREAK_LABEL = 'Compact at a natural break';
export const COLD_LABEL = 'Compact when the prompt cache has expired';

const WARN_INFO = {
  lead: 'The context ring in the composer turns amber at this point.',
  items: [
    { label: 'Range', text: 'From 30% to 90%, at least 5 points below the compaction point.' },
    { label: 'Applies to', text: 'Every chat, from its next reply.' },
  ],
  footer: 'If enabled, natural breaks can trigger compaction from this point.',
};

const COMPACT_INFO = {
  lead: 'Before your next message, Spark shrinks the agent’s context to a summary.',
  items: [
    { label: 'On', text: 'Spark compacts and notes it in the work log.' },
    { label: 'Keep going', text: 'The card returns 10 points later, at most at 95%.' },
    {
      label: 'Off',
      text: 'Spark asks before compacting. Your agent can still compact on its own.',
    },
  ],
  footer: 'The full transcript always stays in the chat.',
};

const IDLE_INFO = {
  lead: 'Claude writes a summary of a long chat you left about 50 minutes ago, just before its prompt cache expires. Your next message then starts from the summary.',
  items: [
    { label: 'Applies to', text: 'Claude chats holding 100K tokens or more, once per pause.' },
    { label: 'Cost', text: 'Each summary uses Claude, even if you never return to the chat.' },
    { label: 'Trade-off', text: 'A summary can drop detail the agent had.' },
    { label: 'Terminal', text: 'New Claude Terminal sessions use Claude’s own idle compaction.' },
  ],
  footer: 'A message you send meanwhile goes first. Codex is unchanged.',
};

const BREAK_INFO = {
  lead: 'From the warning point, a natural break can trigger compaction before your next message, even with a warm cache.',
  items: [
    {
      label: 'Natural break',
      text: 'The agent finished its plan, or opened a pull request.',
    },
    { label: 'Automatic off', text: 'The card asks at the break instead.' },
    { label: 'Fallback', text: 'The compaction point still applies.' },
  ],
  footer: 'Never mid-reply or while a card waits.',
};

type Check = (percent: number) => string | null;

function parsedPercent(text: string): number {
  const trimmed = text.trim().replace(/%$/, '').trim();
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

function usePercentField(saved: number, check: Check, onCommit: (percent: number) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const error = draft === null ? null : check(parsedPercent(draft));
  return {
    value: draft ?? String(saved),
    error,
    edit: setDraft,
    reset: () => setDraft(null),
    commit: () => {
      if (draft === null || error) return;
      const next = parsedPercent(draft);
      setDraft(null);
      if (next !== saved) onCommit(next);
    },
  };
}

type PercentField = ReturnType<typeof usePercentField>;

function PercentInput({
  label,
  field,
  hintId,
}: {
  label: string;
  field: PercentField;
  hintId: string;
}) {
  return (
    <span className="spark-money">
      <input
        className="inp spark-num spark-pct"
        inputMode="numeric"
        aria-label={label}
        aria-describedby={hintId}
        aria-invalid={field.error ? true : undefined}
        value={field.value}
        onChange={(event) => field.edit(event.target.value)}
        onBlur={field.commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          field.commit();
        }}
      />
      <span aria-hidden="true">%</span>
    </span>
  );
}

function WarnSetting({ profile }: { profile: Profile }) {
  const hintId = useId();
  const setting = useProfileSetting(profile.compactWarnPercent, (value) => ({
    compactWarnPercent: value,
  }));
  const field = usePercentField(
    setting.value,
    (percent) => compactionThresholdError(percent, profile.compactAtPercent),
    setting.set,
  );
  const hint = field.error ?? setting.error ?? 'The context ring turns amber.';
  return (
    <SettingRow
      label={WARN_LABEL}
      info={WARN_INFO}
      doc={{ page: 'compaction', heading: 'change-when-spark-compacts' }}
      inline={Boolean(field.error || setting.error)}
      hint={hint}
      hintId={hintId}
    >
      <PercentInput label="Warn at, in percent" field={field} hintId={hintId} />
    </SettingRow>
  );
}

function compactHint(on: boolean, percent: number): string {
  if (!on) return `Off. Spark offers the card at ${percent}% instead.`;
  return `Asks again at ${reaskPercent(percent)}% if you keep going.`;
}

function CompactAtSetting({ profile }: { profile: Profile }) {
  const at = useProfileSetting(profile.compactAtPercent, (value) => ({ compactAtPercent: value }));
  const on = useProfileSetting(profile.autoCompact, (value) => ({ autoCompact: value }));
  const field = usePercentField(
    at.value,
    (percent) => compactionThresholdError(profile.compactWarnPercent, percent),
    at.set,
  );
  const hint = field.error ?? at.error ?? on.error ?? compactHint(on.value, at.value);
  return (
    <SwitchValueSetting
      label={COMPACT_LABEL}
      info={COMPACT_INFO}
      doc={{ page: 'compaction', heading: 'change-when-spark-compacts' }}
      inline={Boolean(field.error || at.error || on.error)}
      hint={hint}
      on={on.value}
      onToggle={(value) => {
        field.reset();
        on.set(value);
      }}
    >
      {(hintId) => (
        <PercentInput label="Compact automatically at, in percent" field={field} hintId={hintId} />
      )}
    </SwitchValueSetting>
  );
}

const COLD_INFO = {
  lead: 'Spark estimates cache expiry from Claude’s usage reports. This can trigger compaction before the context threshold.',
  items: [
    {
      label: 'When',
      text: 'The chat holds at least 100K tokens and the longest reported cache lifetime has passed.',
    },
    { label: 'Summary', text: 'Built by Spark from the chat, with no model call.' },
    { label: 'Automatic off', text: 'A card asks before Spark starts from a summary.' },
    { label: 'Not covered', text: 'Codex, a cache that expires mid-turn, Terminal sessions.' },
  ],
  footer: 'The full transcript always stays in the chat.',
};

function coldHint(on: boolean, profile: Profile): string {
  if (!on) return 'Cache expiry alone won’t trigger compaction.';
  return profile.autoCompact
    ? 'Spark may start from a summary after estimated expiry in chats with at least 100K tokens.'
    : 'Spark asks with a card before your next message.';
}

function breakHint(on: boolean, profile: Profile): string {
  if (!on) return `Finishing a plan or opening a PR won’t trigger compaction.`;
  const action = profile.autoCompact ? 'compacts' : 'asks with the card';
  return `From ${profile.compactWarnPercent}%, Spark ${action} after a completed plan or an opened PR, even with a warm cache.`;
}

function BreakSetting({ profile }: { profile: Profile }) {
  return (
    <ProfileSwitchSetting
      enabled={profile.compactAtBreak}
      label={BREAK_LABEL}
      info={BREAK_INFO}
      doc={{ page: 'compaction', heading: 'change-when-spark-compacts' }}
      hint={(on) => breakHint(on, profile)}
      toUpdate={(value) => ({ compactAtBreak: value })}
    />
  );
}

function idleHint(on: boolean, profile: Profile): string {
  if (!on) return 'Claude never compacts an idle chat or Terminal session.';
  return profile.autoCompact
    ? 'Claude summarizes a long idle chat just before its prompt cache expires.'
    : 'Chats wait until automatic compaction is on. Terminal sessions still compact.';
}

export function CompactionSettings({ profile }: { profile: Profile }) {
  return (
    <SettingsGroup title="Context compaction">
      <WarnSetting profile={profile} />
      <CompactAtSetting profile={profile} />
      <ProfileSwitchSetting
        enabled={profile.compactIdleConversations}
        label={IDLE_COMPACT_LABEL}
        info={IDLE_INFO}
        doc={{ page: 'compaction', heading: 'compact-idle-chats' }}
        hint={(on) => idleHint(on, profile)}
        toUpdate={(value) => ({ compactIdleConversations: value })}
      />
      <BreakSetting profile={profile} />
      <ProfileSwitchSetting
        enabled={profile.compactColdCache}
        label={COLD_LABEL}
        info={COLD_INFO}
        doc={{ page: 'expired-cache' }}
        hint={(on) => coldHint(on, profile)}
        toUpdate={(value) => ({ compactColdCache: value })}
      />
      <HandoffSetting profile={profile} />
    </SettingsGroup>
  );
}
