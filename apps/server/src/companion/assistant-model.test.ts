import { describe, expect, it } from 'vitest';
import { FAST_TIER, fastModelFor } from '../providers/fast-tier.ts';
import { assistantPick } from './assistant-model.ts';
import { cardById } from '../model-cards/cards.ts';

const CLAUDE = [
  { id: 'default', label: 'Default (recommended)' },
  { id: 'sonnet', label: 'Sonnet 5.5' },
  { id: 'opus[1m]', label: 'Opus 5.5' },
];
const CODEX = [
  { id: 'gpt-6-sol', label: '6 Sol' },
  { id: 'gpt-6-luna', label: '6 Luna' },
];
const ZAI = [
  { id: 'glm-5.3', label: 'GLM-5.3' },
  { id: 'glm-5.3-flash', label: 'GLM-5.3-Flash' },
];
const EFFORTS = ['low', 'medium', 'high'];
const FAST = { modelChoice: 'fast', model: null, effort: null } as const;

describe('Ask Spark fast tier', () => {
  it('names a model card Spark knows for every provider with fixed models', () => {
    for (const card of Object.values(FAST_TIER)) {
      if (card) expect(cardById(card)).not.toBeNull();
    }
  });

  it('has no fast tier for a custom endpoint, so Ask Spark keeps its default model', () => {
    const offered = [{ id: 'opus', label: 'qwen3-coder' }];
    expect(fastModelFor('custom', offered)).toBeNull();
    expect(assistantPick(FAST, 'custom', offered, ['low', 'high'])).toEqual({
      model: null,
      effort: null,
      fastEffort: null,
      noFastModel: true,
    });
  });

  it('runs Claude on Sonnet 5.5 at medium effort, found through the alias Claude offers', () => {
    expect(fastModelFor('claude', CLAUDE)?.id).toBe('sonnet');
    expect(assistantPick(FAST, 'claude', CLAUDE, EFFORTS)).toEqual({
      model: 'sonnet',
      effort: 'medium',
      fastEffort: 'medium',
      noFastModel: false,
    });
  });

  it('runs Codex on 6 Luna at medium, and Z.ai, which offers no medium, at low', () => {
    expect(assistantPick(FAST, 'codex', CODEX, EFFORTS)).toMatchObject({
      model: 'gpt-6-luna',
      effort: 'medium',
    });
    expect(assistantPick(FAST, 'zai', ZAI, ['low', 'high', 'max'])).toMatchObject({
      model: 'glm-5.3-flash',
      effort: 'low',
    });
  });

  it('keeps the default model and says so when the provider offers no fast model', () => {
    const older = [{ id: 'sonnet', label: 'Sonnet 5' }];
    expect(assistantPick(FAST, 'claude', older, EFFORTS)).toEqual({
      model: null,
      effort: 'medium',
      fastEffort: 'medium',
      noFastModel: true,
    });
  });

  it('drops an effort the provider does not offer', () => {
    expect(assistantPick(FAST, 'claude', CLAUDE, ['high', 'max'])).toMatchObject({
      model: 'sonnet',
      effort: null,
      fastEffort: null,
    });
    expect(assistantPick({ ...FAST, effort: 'max' }, 'claude', CLAUDE, EFFORTS).effort).toBe(
      'medium',
    );
  });

  it('lets a picked effort replace the fast default', () => {
    expect(assistantPick({ ...FAST, effort: 'high' }, 'claude', CLAUDE, EFFORTS).effort).toBe(
      'high',
    );
  });

  it('follows the chat default when asked, and a picked model only while it is offered', () => {
    expect(
      assistantPick(
        { modelChoice: 'default', model: null, effort: null },
        'claude',
        CLAUDE,
        EFFORTS,
      ),
    ).toEqual({ model: null, effort: null, fastEffort: 'medium', noFastModel: false });
    const picked = { modelChoice: 'pick', model: 'opus[1m]', effort: 'medium' } as const;
    expect(assistantPick(picked, 'claude', CLAUDE, EFFORTS)).toMatchObject({
      model: 'opus[1m]',
      effort: 'medium',
    });
    expect(assistantPick(picked, 'codex', CODEX, EFFORTS).model).toBeNull();
  });
});
