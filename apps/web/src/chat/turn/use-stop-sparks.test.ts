import { expect, it } from 'vitest';
import { sparkStopLabel } from './use-stop-sparks.ts';

it('names one Spark and counts several', () => {
  expect(sparkStopLabel(['Triage'])).toBe('Stop Triage');
  expect(sparkStopLabel(['Triage', 'Pip', 'Scout'])).toBe('Stop 3 Sparks');
});
