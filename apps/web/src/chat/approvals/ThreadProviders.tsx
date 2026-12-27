import {
  providerName,
  REMEMBER_PROVIDERS,
  type ApprovalOption,
  resetTimeText,
  shownPercent,
  type StartThreadsAction,
} from '@spark-outpost/contracts';
import { usePlanUsage } from '../../usage/plan-usage.ts';

export function ThreadProviders({
  action,
  options,
}: {
  action: StartThreadsAction;
  options: ApprovalOption[];
}) {
  if (!action.leadProvider) return null;
  return (
    <ProviderUsage
      lead={action.leadProvider}
      action={action}
      remember={options.some((o) => o.optionId === REMEMBER_PROVIDERS)}
    />
  );
}

function ProviderUsage({
  lead,
  action,
  remember,
}: {
  lead: string;
  action: StartThreadsAction;
  remember: boolean;
}) {
  const others = [...new Set(action.pieces.map((p) => p.provider).filter((id) => id !== lead))];
  const { plans, now } = usePlanUsage([lead, ...others]);
  const windows = plans.flatMap((plan) =>
    plan.windows
      .filter((w) => w.window === 'five_hour')
      .map((w) => ({ provider: plan.provider, reading: w })),
  );
  if (!others.length && !windows.length) return null;
  return (
    <div className="sac-providers">
      {others.length > 0 && (
        <strong>
          {providerName(lead)} → {others.map(providerName).join(', ')}
        </strong>
      )}
      {remember && <span>“Always allow” saves this pairing across chats in this workspace.</span>}
      {windows.map(({ provider, reading }) => (
        <span key={provider}>
          {providerName(provider)} · 5h · {shownPercent(reading.usedPercent)}% used ·{' '}
          <span style={{ whiteSpace: 'nowrap' }}>
            resets {resetTimeText(new Date(reading.resetsAt), now)}
          </span>
        </span>
      ))}
    </div>
  );
}
