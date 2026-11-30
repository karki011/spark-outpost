import type { RetiringPick } from '@spark-outpost/contracts';
import { countLabel } from '../ui/count-label.ts';

function retirementWords(pick: RetiringPick): string {
  const verb = pick.state === 'retired' ? 'retired' : 'retiring';
  if (!pick.on) return verb;
  const day = new Date(`${pick.on}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return `${verb} ${day}`;
}

export function retiringPickTitle(pick: RetiringPick): string {
  const verb = pick.count === 1 ? 'uses' : 'use';
  return `${countLabel(pick.count, 'setting')} ${verb} ${pick.label}, ${retirementWords(pick)}`;
}
