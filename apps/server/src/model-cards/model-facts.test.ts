import { describe, expect, it } from 'vitest';
import type { ModelOption } from '@spark-outpost/contracts';
import { modelLifecycle, storedModelFacts, successorFor } from './model-facts.ts';

const now = new Date('2026-11-30T12:00:00Z');

function option(id: string, label: string, extra: Partial<ModelOption> = {}): ModelOption {
  return { id, label, description: null, retiresNotBefore: null, ...extra };
}

describe('where a model’s effort levels and retirement come from', () => {
  it('takes the agent’s levels and default first', () => {
    const facts = { efforts: ['low', 'high'], defaultEffort: 'high' };
    expect(modelLifecycle({ id: 'gpt-6-luna' }, 'codex', facts)).toMatchObject({
      efforts: ['low', 'high'],
      defaultEffort: 'high',
    });
  });

  it('falls back to the card, then to nothing for a model neither knows', () => {
    expect(modelLifecycle({ id: 'gpt-6-luna' }, 'codex', undefined)).toMatchObject({
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      defaultEffort: 'medium',
    });
    expect(modelLifecycle({ id: 'gpt-9' }, 'codex', undefined)).toEqual({ retiresNotBefore: null });
  });

  it('keeps an agent default only when the model offers it', () => {
    const facts = { efforts: ['low'], defaultEffort: 'medium' };
    expect(modelLifecycle({ id: 'gpt-9' }, 'codex', facts)).toEqual({
      retiresNotBefore: null,
      efforts: ['low'],
    });
  });

  it('retires a model on the earlier of the agent’s and the card’s dates', () => {
    expect(
      modelLifecycle({ id: 'gpt-5.6-sol' }, 'codex', { retiresOn: '2026-12-23' }).retiresNotBefore,
    ).toBe('2026-12-23');
    expect(
      modelLifecycle({ id: 'claude-haiku-4-5' }, 'claude', { retiresOn: '2027-01-01' })
        .retiresNotBefore,
    ).toBe('2026-10-15');
  });

  it('drops stored facts that do not match the schema', () => {
    expect(storedModelFacts({ 'gpt-6-sol': { efforts: 'all' } })).toEqual({});
    expect(storedModelFacts(null)).toEqual({});
  });
});

describe('the successor for a retiring model', () => {
  const target = { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' };
  const offered = [
    option('gpt-6-luna', 'GPT-6 Luna'),
    option('gpt-6.1-sol', 'GPT-6.1 Sol'),
    option('gpt-6.2-sol', 'GPT-6.2 Sol'),
  ];

  it('is the model the agent names when it is offered and not retiring', () => {
    const facts = { 'gpt-5.6-sol': { successor: 'gpt-6.2-sol' } };
    expect(successorFor('codex', target, facts, offered, now)).toEqual({
      id: 'gpt-6.2-sol',
      label: 'GPT-6.2 Sol',
    });
  });

  it('falls back to the nearest usable model when the named one is retiring or missing', () => {
    const retiring = offered.map((model) =>
      model.id === 'gpt-6.2-sol' ? { ...model, retiresNotBefore: '2026-12-01' } : model,
    );
    const facts = { 'gpt-5.6-sol': { successor: 'gpt-6.2-sol' } };
    expect(successorFor('codex', target, facts, retiring, now)?.id).toBe('gpt-6.1-sol');
  });

  it('is none when nothing else can take over', () => {
    expect(successorFor('codex', target, {}, [option('gpt-5.6-sol', 'GPT-5.6 Sol')], now)).toBe(
      null,
    );
  });
});
