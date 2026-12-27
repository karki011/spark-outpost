import { useRailTooltip } from './navigation/use-rail-tooltip.ts';
import { useId, type ReactNode } from 'react';
import { providerName } from '@spark-outpost/contracts';
import { tipText, type RichTip } from '../ui/Tooltip.tsx';
import { asOfText, mostUsed, NEAR_LIMIT, planItems, type ShownPlan } from '../usage/plan-usage.ts';
import './plan-ring.css';

const RADIUS = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function Ring({ percent, full }: { percent: number; full: boolean }) {
  const filled = (CIRCUMFERENCE * percent) / 100;
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden="true" className="plan-ring-svg">
      <circle className="plan-ring-track" cx={10} cy={10} r={RADIUS} />
      <circle
        className={full ? 'plan-ring-fill full' : 'plan-ring-fill'}
        cx={10}
        cy={10}
        r={RADIUS}
        strokeDasharray={`${filled} ${CIRCUMFERENCE}`}
        transform="rotate(-90 10 10)"
      />
    </svg>
  );
}

export function PlanRing({
  name,
  open,
  children,
  readings,
  now,
}: {
  name: string;
  open: () => void;
  children: ReactNode;
  readings: ShownPlan[];
  now: Date;
}) {
  const plan = readings[0];
  const label = 'Your profile, ' + name;
  if (!plan)
    return (
      <ProfileButton label={label} open={open}>
        {children}
      </ProfileButton>
    );
  return (
    <UsageRing plan={plan} readings={readings} now={now} profile={label} open={open}>
      {children}
    </UsageRing>
  );
}

function ProfileButton({
  label,
  open,
  children,
}: {
  label: string;
  open: () => void;
  children: ReactNode;
}) {
  const { triggerProps, tooltip } = useRailTooltip(label);
  return (
    <>
      <button
        type="button"
        className="nav-user"
        {...triggerProps}
        aria-label={label}
        aria-haspopup="dialog"
        onClick={open}
      >
        {children}
      </button>
      {tooltip}
    </>
  );
}

function UsageRing({
  plan,
  readings,
  now,
  profile,
  open,
  children,
}: {
  plan: ShownPlan;
  readings: ShownPlan[];
  now: Date;
  profile: string;
  open: () => void;
  children: ReactNode;
}) {
  const name = providerName(plan.provider);
  const multiple = readings.length > 1;

  const near = readings.some((p) =>
    p.windows.some(
      (w) =>
        (w.window === 'five_hour' || w.window === 'seven_day') &&
        (w.limited || w.usedPercent >= NEAR_LIMIT) &&
        now.getTime() - Date.parse(w.observedAt) <= 900000,
    ),
  );
  const hint = near
    ? 'Automatic delegation can favor another connected provider near a limit.'
    : '';
  const tip: RichTip = multiple
    ? {
        lead: name + ' · highest reported usage',
        ...(hint ? { footer: hint } : {}),
        items: readings.map((current) => ({
          label: providerName(current.provider),
          percent: mostUsed(current),
          text: [
            ...planItems(current, now).map((item) => item.label + ' ' + item.text),
            asOfText(current),
          ].join('\n'),
        })),
      }
    : {
        lead: name + ' plan',
        items: planItems(plan, now),
        footer: [asOfText(plan), hint].filter(Boolean).join(' · '),
      };
  const { triggerProps, tooltip } = useRailTooltip(tip, 'top');
  const textId = useId();
  const percent = mostUsed(plan);
  const full =
    percent >= NEAR_LIMIT || readings.some((p) => p.windows.some((window) => window.limited));
  return (
    <>
      <button
        type="button"
        className="nav-user plan-ring"
        aria-label={profile}
        aria-haspopup="dialog"
        {...triggerProps}
        aria-describedby={textId}
        onClick={open}
      >
        <Ring percent={percent} full={full} />
        {children}
        <span hidden>{percent}%</span>
      </button>
      <span id={textId} hidden>
        {tipText(tip)}
      </span>
      {tooltip}
    </>
  );
}
