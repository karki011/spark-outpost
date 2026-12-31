import { describe, expect, it } from 'vitest';
import { delegationPolicy } from '../agents/delegation-policy.ts';
import { providerDelegation, spawnModels, spawnName } from './slots.ts';

const NOW = new Date('2026-11-29T00:00:00Z');

const CLAUDE = [
  { id: 'default', label: 'Default' },
  { id: 'haiku', label: 'Haiku 5.5' },
  { id: 'sonnet', label: 'Sonnet 5.5' },
  { id: 'opus[1m]', label: 'Opus 5.5 (1M context)' },
  { id: 'fable', label: 'Fable 5.2' },
  { id: 'claude-fable-5-1[1m]', label: 'Fable 5.1' },
  { id: 'claude-opus-5', label: 'Opus 5' },
];

const CODEX = [
  { id: 'gpt-6-luna', label: '6 Luna' },
  { id: 'gpt-6-sol', label: '6 Sol' },
  { id: 'gpt-6-astra', label: '6 Astra' },
];

function effective(provider: string, models: typeof CLAUDE, choices = {}) {
  const { slots } = providerDelegation(provider, models, choices, NOW);
  return Object.fromEntries(slots.map((slot) => [slot.tier, slot.model?.id ?? null]));
}

describe('spawnName', () => {
  it('names a Claude model by the alias its sub-agent tool accepts', () => {
    expect(spawnName('claude', 'opus[1m]')).toBe('opus');
    expect(spawnName('claude', 'fable')).toBe('fable');
    expect(spawnName('claude', 'claude-fable-5-1[1m]')).toBeNull();
    expect(spawnName('claude', 'claude-opus-5')).toBeNull();
  });

  it('names a Codex model by its id and no other provider’s', () => {
    expect(spawnName('codex', 'gpt-6-sol')).toBe('gpt-6-sol');
    expect(spawnName('zai', 'glm-5.3')).toBeNull();
  });
});

describe('providerDelegation', () => {
  it('suggests the small, mid and top models and leaves frontier out', () => {
    expect(effective('claude', CLAUDE)).toEqual({
      light: 'haiku',
      medium: 'sonnet',
      heavy: 'opus[1m]',
    });
  });

  it('leaves a slot empty when the agent offers no model of that kind', () => {
    expect(effective('codex', CODEX)).toEqual({
      light: 'gpt-6-luna',
      medium: 'gpt-6-sol',
      heavy: null,
    });
  });

  it('uses the user’s choice over the suggestion, frontier included', () => {
    const { slots } = providerDelegation('claude', CLAUDE, { heavy: 'fable' }, NOW);
    expect(slots[2]).toEqual({
      tier: 'heavy',
      chosen: 'fable',
      suggested: 'opus[1m]',
      model: { id: 'fable', label: 'Fable 5.2', cardId: 'claude-fable-5-2' },
    });
  });

  it('falls back to the suggestion when the chosen model is no longer offered', () => {
    const { slots } = providerDelegation('claude', CLAUDE, { light: 'haiku-3' }, NOW);
    expect(slots[0]).toMatchObject({ chosen: null, model: { id: 'haiku' } });
  });

  it('offers nothing for an agent that cannot name a model', () => {
    const delegation = providerDelegation('zai', [{ id: 'glm-5.3', label: 'GLM-5.3' }], {}, NOW);
    expect(delegation.options).toEqual([]);
    expect(spawnModels('zai', delegation)).toEqual([]);
  });

  it('never offers the agent default as a choice', () => {
    const { options } = providerDelegation('claude', CLAUDE, {}, NOW);
    expect(options.map((option) => option.id)).toEqual(['haiku', 'sonnet', 'opus[1m]', 'fable']);
    expect(options[2]?.label).toBe('Opus 5.5');
  });
});

describe('the delegation wording', () => {
  it('names each model by what the delegation tool accepts', () => {
    const models = spawnModels('claude', providerDelegation('claude', CLAUDE, {}, NOW));
    const policy = delegationPolicy(models);
    expect(policy).toContain(
      'Set the worker’s model to its tier’s model. The models for delegated work: light = Haiku 5.5 (model "haiku"), medium = Sonnet 5.5 (model "sonnet"), heavy = Opus 5.5 (model "opus", "opus[1m]" for a thread). A tier not listed',
    );
    expect(policy).not.toContain('explicitly chose');
  });

  it('says the user chose a model only for the tiers they picked', () => {
    const some = spawnModels(
      'claude',
      providerDelegation('claude', CLAUDE, { heavy: 'fable' }, NOW),
    );
    expect(delegationPolicy(some)).toContain(
      'heavy = Fable 5.2 (model "fable"). The user explicitly chose the heavy model in Spark.',
    );
    const all = { light: 'haiku', medium: 'sonnet', heavy: 'fable' };
    const every = spawnModels('claude', providerDelegation('claude', CLAUDE, all, NOW));
    expect(delegationPolicy(every)).toContain('The user explicitly chose all of them in Spark.');
  });

  it('says nothing about tiers when no model can be named', () => {
    const policy = delegationPolicy([]);
    expect(policy).not.toContain('models for delegated work');
    expect(policy).toContain('try up to three times');
    expect(policy).toContain('done, blocked or partial');
  });

  it('moves a blocked slice one tier up before anything else, and names when to re-plan', () => {
    const policy = delegationPolicy([]);
    expect(policy).toContain('first hand it fresh to the next heavier tier');
    expect(policy).toContain(
      'A heavy slice, or one with no heavier model to go to, skips that step.',
    );
    expect(policy).toContain('name what would make the plan wrong');
  });

  it('keeps the slice table out of progress updates', () => {
    const policy = delegationPolicy([]);
    expect(policy).toContain('one short line per slice that changed, never a table');
    expect(policy).toContain('Only your final reply');
  });

  it('asks the lead to flag a simpler path, reproduce bugs, try UI changes and never weaken a check', () => {
    const policy = delegationPolicy([]);
    expect(policy).toContain('a flaw or a simpler path, say so in two lines, then continue');
    expect(policy).toContain('reproduce it first where practical and add a test that catches it');
    expect(policy).toContain(
      'use the changed flow in the running app when the session has the tools',
    );
    expect(policy).toContain(
      'Never weaken an assertion, skip a test or silence a lint error to pass',
    );
  });

  it('asks for measured optimisation, tests that stand alone and a reviewer who flags coupling', () => {
    const policy = delegationPolicy([]);
    expect(policy).toContain('Optimise for speed only after measuring.');
    expect(policy).toContain('A test sets up its own state and passes alone and in any order.');
    expect(policy).toContain(
      'reaches into another module’s internals, forces an unrelated file to change, or makes one function both change state and return an answer',
    );
    expect(delegationPolicy([], false)).toContain('passes alone and in any order');
  });

  it('asks for a brief that stands alone, counts findings as done and reruns checks only for a gap', () => {
    const policy = delegationPolicy([]);
    expect(policy).toContain('The worker sees only the brief: make it stand alone.');
    expect(policy).toContain(
      'A check or review that ran and found problems is done: the findings are the result.',
    );
    expect(policy).toContain(
      'Rerun a worker’s check only for a gap or contradiction in its report.',
    );
  });

  it('stays within its size cap', () => {
    expect(delegationPolicy([]).length).toBeLessThanOrEqual(8100);
  });
});
