import { describe, expect, it } from 'vitest';
import {
  checkPlanFor,
  NO_REVIEWER,
  REPORTED_BLOCKED,
  reviewerFor,
  type ReviewerOption,
} from './decide.ts';

const TOP = 2;
const FRONTIER = 3;
const MID = 1;

function model(id: string, rank: number | null, card: string | null = id) {
  return { id, label: id.toUpperCase(), card, rank };
}

const claude: ReviewerOption = {
  provider: 'claude',
  reviews: true,
  models: [model('opus', FRONTIER), model('sonnet', TOP), model('haiku', MID)],
};
const codex: ReviewerOption = {
  provider: 'codex',
  reviews: true,
  models: [model('gpt-mini', MID), model('gpt', FRONTIER)],
};

describe('reviewerFor', () => {
  it('takes the chosen reviewer when it is connected and not the thread model', () => {
    const chosen = { provider: 'claude', model: 'haiku' };
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [claude, codex], chosen)).toEqual({
      provider: 'claude',
      model: 'haiku',
      label: 'HAIKU',
    });
  });

  it('never takes the thread model, even when chosen', () => {
    const chosen = { provider: 'claude', model: 'opus' };
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [claude, codex], chosen)?.model).toBe(
      'gpt',
    );
  });

  it('ignores a chosen model that is no longer connected', () => {
    const chosen = { provider: 'gemini', model: 'pro' };
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [claude, codex], chosen)?.model).toBe(
      'gpt',
    );
  });

  it('picks the strongest top or frontier model of another reviewing provider', () => {
    expect(reviewerFor({ provider: 'codex', model: 'gpt' }, [claude, codex], null)).toEqual({
      provider: 'claude',
      model: 'opus',
      label: 'OPUS',
    });
  });

  it('skips a provider that does not review and models below top', () => {
    const quiet = { ...codex, reviews: false };
    const weak = { provider: 'zai', reviews: true, models: [model('glm', MID)] };
    expect(
      reviewerFor({ provider: 'claude', model: 'sonnet' }, [claude, quiet, weak], null),
    ).toEqual({ provider: 'claude', model: 'opus', label: 'OPUS' });
  });

  it('falls back to a higher model of the same provider, then any other model of it', () => {
    expect(reviewerFor({ provider: 'claude', model: 'haiku' }, [claude], null)?.model).toBe('opus');
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [claude], null)?.model).toBe(
      'sonnet',
    );
  });

  it('treats an alias of the same card as the same model', () => {
    const aliased = {
      ...claude,
      models: [model('opus', FRONTIER), model('opus-latest', FRONTIER, 'opus')],
    };
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [aliased], null)).toBeNull();
  });

  it('knows the thread model by its card when it ran under an id that is not offered', () => {
    const offered = {
      ...claude,
      models: [model('opus[1m]', FRONTIER, 'claude-opus-5-5'), model('sonnet', TOP)],
    };
    const chosen = { provider: 'claude', model: 'opus[1m]' };
    const thread = { provider: 'claude', model: 'claude-opus-5-5[1m]' };
    expect(reviewerFor(thread, [offered], chosen)).toMatchObject({ model: 'sonnet' });
    expect(reviewerFor(thread, [offered], null)).toMatchObject({ model: 'sonnet' });
  });

  it('finds nothing when the only model is the thread model or the model is unknown', () => {
    const lone = { ...claude, models: [model('opus', FRONTIER)] };
    expect(reviewerFor({ provider: 'claude', model: 'opus' }, [lone], null)).toBeNull();
    expect(reviewerFor({ provider: 'claude', model: null }, [claude], null)).toBeNull();
  });
});

describe('checkPlanFor', () => {
  const reviewer = { provider: 'codex', model: 'gpt', label: 'GPT' };
  const facts = { enabled: true, turnSucceeded: true, changedCode: true, blocked: false, reviewer };

  it('checks a succeeded turn that changed code when a reviewer is found', () => {
    expect(checkPlanFor(facts)).toEqual({ action: 'check', reviewer });
  });

  it.each([
    ['the setting is off', { enabled: false }],
    ['the turn did not succeed', { turnSucceeded: false }],
    ['nothing changed', { changedCode: false }],
  ])('skips silently when %s', (_, change) => {
    expect(checkPlanFor({ ...facts, ...change })).toEqual({ action: 'skip', reason: null });
  });

  it('skips with a reason when the thread reported blocked or no reviewer is found', () => {
    expect(checkPlanFor({ ...facts, blocked: true })).toEqual({
      action: 'skip',
      reason: REPORTED_BLOCKED,
    });
    expect(checkPlanFor({ ...facts, reviewer: null })).toEqual({
      action: 'skip',
      reason: NO_REVIEWER,
    });
  });
});
