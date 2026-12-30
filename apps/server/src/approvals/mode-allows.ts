import type { ModePosture } from '@spark-outpost/contracts';
import { floorRuling, type SparkRuleSet } from '../spark-rules/resolve.ts';
import type { OutsideWriteAsks } from './rails.ts';

export function modeAllows(posture: ModePosture, request: { kind: string }): boolean {
  if (posture === 'full_access' || posture === 'auto') return true;
  return posture === 'edits' && request.kind === 'edit';
}

export function outsideWriteAsks(
  posture: ModePosture,
  rules: SparkRuleSet,
  granted: boolean,
): OutsideWriteAsks {
  if (granted) return 'none';
  const askedByDefault = floorRuling(rules, 'WriteOutside') === null;
  return posture === 'full_access' && askedByDefault ? 'targeted' : 'all';
}
