import { describe, expect, it } from 'vitest';
import { packagePlan } from '../../../test/agent-install-support.ts';
import { confirmDigest } from './confirm-digest.ts';

describe('what a confirm covers', () => {
  const plan = packagePlan({ env: { A: '1', B: '2' } });
  const digest = confirmDigest(plan, { license: 'MIT' });

  it('is the same however the saved index orders its keys', () => {
    const { env, ...rest } = plan;
    const reordered = { env: { B: env.B!, A: env.A! }, ...rest };
    expect(confirmDigest(reordered, { license: 'MIT' })).toBe(digest);
  });

  it('changes with the arguments, the environment and the license', () => {
    const others = [
      confirmDigest({ ...plan, args: ['--other'] }, { license: 'MIT' }),
      confirmDigest({ ...plan, env: { ...plan.env, C: '3' } }, { license: 'MIT' }),
      confirmDigest(plan, { license: 'proprietary' }),
    ];
    expect(new Set([digest, ...others]).size).toBe(4);
  });
});
