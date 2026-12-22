import { describe, expect, it } from 'vitest';
import { assistantPick } from '../companion/assistant-model.ts';
import { meetingQuestionsOn } from '../meetings/questions-model.ts';
import { emptyAccess } from '../model-access/access.ts';
import { nearestUsable } from '../model-access/nearest.ts';
import { tierInfo } from '../model-access/tiers.ts';
import { replacementFor } from '../model-access/view.ts';
import { fastModelFor } from '../providers/fast-tier.ts';
import { cardFor, effectiveDefaultModel, retirementOf } from './cards.ts';

const NOW = new Date('2026-12-21T12:00:00Z');
const model = (id: string, label: string) => ({ id, label });
const OLDER = [
  model('haiku', 'Haiku 5.5'),
  model('claude-fable-5-1', 'Fable 5.1'),
  model('claude-haiku-4-5-20251001', 'Haiku 4.5'),
  model('claude-sonnet-5', 'Sonnet 5'),
  model('claude-opus-5', 'Opus 5'),
];
const DEFAULT = model('default', 'Default (recommended)');
const FABLE = model('claude-fable-5-2', 'Fable 5.2');
const OPUS_56 = model('opus', 'Opus 5.6');
const OPUS_55 = model('claude-opus-5-5', 'Opus 5.5');
const SONNET_56 = model('sonnet', 'Sonnet 5.6');
const CLAUDE_354 = [
  DEFAULT,
  OPUS_56,
  OPUS_55,
  FABLE,
  SONNET_56,
  model('claude-sonnet-5-5', 'Sonnet 5.5'),
  ...OLDER,
];
const CLAUDE_353 = [
  DEFAULT,
  model('opus', 'Opus 5.5'),
  FABLE,
  model('sonnet', 'Sonnet 5.5'),
  ...OLDER,
];
const without = (...ids: string[]) => CLAUDE_354.filter(({ id }) => !ids.includes(id));
const ADAPTER_DEFAULTS = ['claude-fable-5-2', 'default', null];

describe('the everyday Claude model', () => {
  const defaultOf = (models: Parameters<typeof effectiveDefaultModel>[1]) =>
    ADAPTER_DEFAULTS.map((adapter) => effectiveDefaultModel('claude', models, adapter, NOW));
  const always = (id: string) => ADAPTER_DEFAULTS.map(() => id);

  it('is Opus 5.6 when both Opus models are offered, in either order', () => {
    expect(defaultOf(CLAUDE_354)).toEqual(always('opus'));
    expect(defaultOf(CLAUDE_354.toReversed())).toEqual(always('opus'));
  });

  it('is Opus 5.6 when only the new one is offered', () => {
    expect(defaultOf(without('claude-opus-5-5', 'claude-sonnet-5-5'))).toEqual(always('opus'));
  });

  it('is Opus 5.5 where 5.6 is turned off or Claude Code is older', () => {
    expect(defaultOf(without('opus', 'sonnet'))).toEqual(always('claude-opus-5-5'));
    expect(defaultOf(CLAUDE_353)).toEqual(always('opus'));
    expect(cardFor(CLAUDE_353[1]!, 'claude')?.id).toBe('claude-opus-5-5');
  });

  it('skips an Opus 5.6 that Claude marks as legacy or that is retiring', () => {
    const marked = (facts: object) =>
      CLAUDE_354.map((entry) => (entry.id === 'opus' ? { ...entry, ...facts } : entry));
    expect(defaultOf(marked({ legacy: 'Older' }))).toEqual(always('claude-opus-5-5'));
    expect(defaultOf(marked({ retired: true }))).toEqual(always('claude-opus-5-5'));
  });

  it('follows the adapter when neither is offered, and never starts on Fable', () => {
    const neither = without('opus', 'claude-opus-5-5');
    expect(effectiveDefaultModel('claude', neither, 'default', NOW)).toBe('default');
    expect(effectiveDefaultModel('claude', neither, null, NOW)).toBeNull();
    expect(effectiveDefaultModel('claude', neither, 'claude-fable-5-2', NOW)).toBe('sonnet');
  });

  it('finds the models by the names the Anthropic API gives them', () => {
    const listed = [
      model('claude-sonnet-5-6', 'Claude Sonnet 5.6'),
      model('claude-opus-5-5', 'Claude Opus 5.5'),
      model('claude-opus-5-6', 'Claude Opus 5.6'),
    ];
    expect(effectiveDefaultModel('claude', listed, listed[0]!.id, NOW)).toBe('claude-opus-5-6');
    expect(effectiveDefaultModel('claude', listed.slice(0, 2), listed[0]!.id, NOW)).toBe(
      'claude-opus-5-5',
    );
  });

  it('moves to Opus 5.5 when the account turns Opus 5.6 down', () => {
    const rated = CLAUDE_354.map((entry) => ({
      ...entry,
      availability: entry.id === 'opus' ? ('unusable' as const) : ('unknown' as const),
    }));
    expect(nearestUsable(OPUS_56, rated, 'claude', NOW)?.id).toBe('claude-opus-5-5');
  });

  it('never moves a refused Opus 5.6 to an Opus 5.5 that Claude marks as legacy', () => {
    const access = {
      ...emptyAccess('cli'),
      rejected: [{ ...OPUS_56, at: NOW.toISOString() }],
    };
    const replacement = (models: Parameters<typeof replacementFor>[2]) =>
      replacementFor('claude', access, models, OPUS_56, NOW)?.id;
    expect(replacement([OPUS_56, OPUS_55, SONNET_56])).toBe('claude-opus-5-5');
    expect(replacement([OPUS_56, { ...OPUS_55, legacy: 'Legacy' }, SONNET_56])).toBe('sonnet');
  });

  it('skips a retiring model under the name the Anthropic API gives it', () => {
    const retiring = new Date('2030-01-01T00:00:00Z');
    const named = model('claude-opus-5-5', 'Claude Opus 5.5');
    const next = model('house-next', 'House Next');
    expect(retirementOf(named, 'claude', retiring)?.state).toBe('retired');
    expect(effectiveDefaultModel('claude', [named, next], named.id, retiring)).toBe('house-next');
  });
});

describe('the fast Claude model', () => {
  const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  const FAST = { modelChoice: 'fast', model: null, effort: null } as const;

  it('is Sonnet 5.6 first, whatever order Claude lists its models in', () => {
    expect(fastModelFor('claude', CLAUDE_354)?.id).toBe('sonnet');
    expect(fastModelFor('claude', CLAUDE_354.toReversed())?.id).toBe('sonnet');
  });

  it('is Sonnet 5.5 where 5.6 is not offered', () => {
    expect(fastModelFor('claude', without('sonnet'))?.id).toBe('claude-sonnet-5-5');
    expect(fastModelFor('claude', CLAUDE_353)).toEqual(model('sonnet', 'Sonnet 5.5'));
  });

  it('still exists for Ask Spark and meetings once Sonnet 5.5 is gone', () => {
    const offered = without('claude-opus-5-5', 'claude-sonnet-5-5');
    expect(assistantPick(FAST, 'claude', offered, EFFORTS)).toEqual({
      model: 'sonnet',
      effort: 'medium',
      fastEffort: 'medium',
      noFastModel: false,
    });
    expect(
      meetingQuestionsOn({
        provider: 'claude',
        pick: null,
        effort: null,
        offered,
        efforts: EFFORTS,
      }),
    ).toMatchObject({ model: 'sonnet', modelLabel: 'Sonnet 5.6' });
  });

  it('is missing, and said to be, when neither is offered', () => {
    const offered = without('sonnet', 'claude-sonnet-5-5');
    expect(assistantPick(FAST, 'claude', offered, EFFORTS)).toMatchObject({
      model: null,
      noFastModel: true,
    });
  });
});

describe('the Claude 5.6 cards', () => {
  it('match the aliases by label and the full ids alone, in the tiers of the 5.5 models', () => {
    expect(cardFor(OPUS_56, 'claude')?.id).toBe('claude-opus-5-6');
    expect(cardFor(SONNET_56, 'claude')?.id).toBe('claude-sonnet-5-6');
    expect(cardFor({ id: 'claude-opus-5-6[1m]' }, 'claude')?.id).toBe('claude-opus-5-6');
    expect(cardFor({ id: 'claude-sonnet-5-6' }, 'claude')?.id).toBe('claude-sonnet-5-6');
    expect(cardFor(model('claude-opus-5-6', 'Claude Opus 5.6'), 'claude')?.id).toBe(
      'claude-opus-5-6',
    );
    expect(cardFor(model('claude-opus-5-6', 'Claude Opus 9'), 'claude')).toBeNull();
    expect(cardFor(model('opus', 'Claude Opus 5.6'), 'zai')).toBeNull();
    expect(tierInfo(OPUS_56, 'claude')).toEqual({ tier: 2, source: 'card' });
    expect(tierInfo(SONNET_56, 'claude')).toEqual({ tier: 1, source: 'card' });
  });
});
