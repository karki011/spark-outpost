import { describe, expect, it } from 'vitest';
import type { RetiringPick } from '@spark-outpost/contracts';
import { modelsHealth } from '../settings/health/health-model.ts';
import { retiringPickTitle } from './retiring-picks.ts';

const pick: RetiringPick = {
  provider: 'codex',
  model: 'gpt-5.6-sol',
  label: 'GPT-5.6 Sol',
  state: 'retiring',
  on: '2026-12-23',
  count: 3,
  successor: { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
};

describe('saved picks of a retiring model', () => {
  it('names the count, the model and the day', () => {
    expect(retiringPickTitle(pick)).toBe('3 settings use GPT-5.6 Sol, retiring Dec 23');
    expect(retiringPickTitle({ ...pick, state: 'retired', count: 1 })).toBe(
      '1 setting uses GPT-5.6 Sol, retired Dec 23',
    );
  });

  it('offers Switch to the successor in Health, and the Models tab when there is none', () => {
    const [retiring] = modelsHealth([pick]);
    expect(retiring).toMatchObject({
      status: 'retiring',
      fix: {
        kind: 'switch',
        from: 'gpt-5.6-sol',
        to: 'gpt-6.2-sol',
        label: 'Switch to GPT-6.2 Sol',
      },
    });
    const [orphan] = modelsHealth([{ ...pick, state: 'retired', successor: null }]);
    expect(orphan).toMatchObject({ status: 'broken', fix: { kind: 'section', section: 'models' } });
  });
});
