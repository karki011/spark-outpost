import { describe, expect, it } from 'vitest';
import { shownModelName, unpinnedModel } from '@spark-outpost/contracts';
import {
  cleanDescription,
  currentModel,
  formatTokens,
  meterLevel,
  optionLabel,
  retiringLabel,
  selectableEfforts,
  shortLabel,
  visibleModels,
  effortFallback,
  offersFast,
} from './model-options.ts';

const capabilities = {
  provider: 'claude' as const,
  models: [
    { id: 'default', label: 'Default (recommended)', description: 'Opus 5.5' },
    { id: 'haiku', label: 'Haiku 4.5', description: null },
  ],
  efforts: [
    { id: 'default', label: 'Default', description: null },
    { id: 'low', label: 'Low', description: null },
    { id: 'high', label: 'High', description: null },
    { id: 'max', label: 'Max', description: null },
  ],
  defaultModel: 'default',
  modes: [],
  defaultMode: null,
  options: [],
  capturedAt: '2026-09-25T00:00:00.000Z',
};

describe('composer model options', () => {
  it('falls back to the agent default model and shortens its label', () => {
    const settings = {
      provider: 'claude' as const,
      model: null,
      effort: 'high',
      permission: null,
      agentMode: null,
      level: null,
      options: {},
    };
    expect(currentModel(settings, capabilities)?.id).toBe('default');
    expect(shortLabel('Default (recommended)')).toBe('Default');
    expect(currentModel({ ...settings, model: 'haiku' }, capabilities)?.label).toBe('Haiku 4.5');
    expect(shownModelName(capabilities.models[0]!)).toBe('Opus 5.5');
    expect(currentModel({ ...settings, model: 'retired-model' }, capabilities)?.id).toBe('default');
    expect(
      shownModelName({ id: 'default', label: 'Default', description: 'Opus (1M context) · Best' }),
    ).toBe('Opus');
    expect(shownModelName(capabilities.models[1]!)).toBe('Haiku 4.5');
  });

  it('checks the agent’s Default for a chat with no model when the agent offers one', () => {
    const live = { ...capabilities, defaultModel: 'haiku' };
    const settings = { model: null };
    expect(currentModel(settings, live)?.id).toBe('default');
    expect(currentModel(settings, { ...live, models: live.models.slice(1) })?.id).toBe('haiku');
  });

  it('checks the model the next turn runs on once the agent’s Default is refused', () => {
    const refused = {
      ...capabilities,
      models: [
        { ...capabilities.models[0]!, availability: 'unusable' as const },
        { id: 'claude-opus-5-5', label: 'Opus 5.5', description: null },
      ],
      defaultModel: 'claude-opus-5-5',
    };
    expect(currentModel({ model: null }, refused)?.id).toBe('claude-opus-5-5');
    expect(currentModel({ model: null }, refused)?.id).toBe(unpinnedModel(refused));
  });

  it('drops a description prefix that repeats the model name', () => {
    const option = (label: string, description: string | null) => ({ id: 'x', label, description });
    expect(cleanDescription(option('Sonnet 5', 'Sonnet 5 · Efficient for routine tasks'))).toBe(
      'Efficient for routine tasks',
    );
    expect(
      cleanDescription(option('Opus 5.5', 'Opus 5.5 with 1M context · Best for everyday tasks')),
    ).toBe('Best for everyday tasks');
    expect(cleanDescription(option('Default (recommended)', 'Opus (1M context)'))).toBe(
      'Opus (1M context)',
    );
    expect(cleanDescription(option('6 Sol', 'Workhorse model · for coding'))).toBe(
      'Workhorse model · for coding',
    );
    expect(cleanDescription(option('6 Sol', null))).toBeNull();
  });

  it('hides the agent default effort and maps effort to meter bars', () => {
    const efforts = selectableEfforts(capabilities);
    expect(efforts.map((effort) => effort.id)).toEqual(['low', 'high', 'max']);
    expect(meterLevel(efforts, 'low')).toBe(1);
    expect(meterLevel(efforts, 'high')).toBe(3);
    expect(meterLevel(efforts, 'max')).toBe(4);
    expect(meterLevel(efforts, 'unknown')).toBe(0);
  });

  it('offers only the efforts the chosen model has, and every one for a model with no card', () => {
    const withLevels = {
      ...capabilities,
      defaultModel: 'opus',
      models: [
        { id: 'haiku', label: 'Haiku 4.5', description: null, efforts: [] },
        { id: 'sonnet', label: 'Sonnet 5.5', description: null, efforts: ['low', 'high'] },
        { id: 'opus', label: 'Opus 5.5', description: null, efforts: ['low', 'high', 'max'] },
        { id: 'new', label: 'New model', description: null },
      ],
    };
    const ids = (model: string | null) =>
      selectableEfforts(withLevels, model).map((effort) => effort.id);
    expect(ids('haiku')).toEqual([]);
    expect(ids('sonnet')).toEqual(['low', 'high']);
    expect(ids('new')).toEqual(['low', 'high', 'max']);
    expect(ids('default')).toEqual(['low', 'high', 'max']);
    expect(ids(null)).toEqual(['low', 'high', 'max']);
  });

  it('formats token counts', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(18_783)).toBe('18.8K');
    expect(formatTokens(650_000)).toBe('650K');
    expect(formatTokens(999_800)).toBe('1M');
    expect(formatTokens(1_000_000)).toBe('1M');
    expect(formatTokens(2_500_000)).toBe('2.5M');
  });
});

describe('optionLabel', () => {
  it('names whose default the agent’s default model is, never the agent default alias', () => {
    const sol = { id: 'gpt-6-sol', label: '6 Sol', description: null };
    const astra = { id: 'gpt-6-astra', label: '6 Astra', description: null };
    const capabilities = {
      provider: 'codex' as const,
      defaultModel: 'gpt-6-sol',
      agentDefaultModel: 'gpt-6-astra',
      models: [sol, astra],
    };
    expect(optionLabel(astra, capabilities)).toBe('6 Astra (Codex’s default)');
    expect(optionLabel(sol, capabilities)).toBe('6 Sol');
    expect(optionLabel(sol, { ...capabilities, agentDefaultModel: null })).toBe('6 Sol');
    expect(optionLabel(sol, undefined)).toBe('6 Sol');
  });

  it('names a provider by its short name', () => {
    const glm = { id: 'glm-5.3', label: 'GLM-5.3', description: null };
    const capabilities = { provider: 'zai' as const, agentDefaultModel: 'glm-5.3', models: [glm] };
    expect(optionLabel(glm, capabilities)).toBe('GLM-5.3 (Z.ai’s default)');
  });

  it('marks no model when the list already has the agent’s Default entry', () => {
    const recommended = { id: 'default', label: 'Default (recommended)', description: null };
    const opus = { id: 'opus', label: 'Opus 5.5', description: null };
    const capabilities = {
      provider: 'claude' as const,
      agentDefaultModel: 'opus',
      models: [recommended, opus],
    };
    expect(optionLabel(opus, capabilities)).toBe('Opus 5.5');
    expect(optionLabel(recommended, { ...capabilities, agentDefaultModel: 'default' })).toBe(
      'Default (recommended)',
    );
  });
});

describe('retiring models', () => {
  const now = new Date('2026-09-28T12:00:00Z');
  const models = [
    { id: 'haiku', label: 'Haiku 4.5', description: null, retiresNotBefore: '2026-10-15' },
    { id: 'sonnet', label: 'Sonnet 5', description: null, retiresNotBefore: '2027-06-30' },
    { id: 'old', label: 'Old', description: null, retiresNotBefore: '2026-01-01' },
    { id: 'sol', label: '6 Sol', description: null },
  ];

  it('hides models retiring within 30 days unless shown or currently picked', () => {
    const ids = (list: { id: string }[]) => list.map((model) => model.id);
    expect(ids(visibleModels(models, 'sonnet', false, now))).toEqual(['sonnet', 'sol']);
    expect(ids(visibleModels(models, 'haiku', false, now))).toEqual(['haiku', 'sonnet', 'sol']);
    expect(ids(visibleModels(models, 'sonnet', true, now))).toEqual([
      'haiku',
      'sonnet',
      'old',
      'sol',
    ]);
  });

  it('labels a retiring or retired model with its plain date', () => {
    expect(retiringLabel(models[0]!, now)).toBe('Retiring Oct 15, 2026');
    expect(retiringLabel(models[2]!, now)).toBe('Retired Jan 1, 2026');
    expect(
      retiringLabel({ id: 'gone', label: 'Gone', description: null, retired: true }, now),
    ).toBe('Retired');
    expect(retiringLabel(models[1]!, now)).toBeNull();
    expect(retiringLabel(models[3]!, now)).toBeNull();
  });
});

describe('an effort the chosen model does not offer', () => {
  const capabilities = {
    defaultModel: 'gpt-6.2-sol',
    efforts: [
      { id: 'medium', label: 'Medium', description: null },
      { id: 'ultra', label: 'Ultra', description: null },
    ],
    models: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: null, efforts: ['medium', 'ultra'] },
      {
        id: 'gpt-6-luna',
        label: 'GPT-6 Luna',
        description: null,
        efforts: ['medium'],
        defaultEffort: 'medium',
      },
      { id: 'gpt-9', label: 'GPT-9', description: null },
    ],
  };

  it('says the model’s default effort is used instead', () => {
    expect(effortFallback('ultra', capabilities, 'gpt-6-luna')).toBe(
      'Ultra isn’t offered by GPT-6 Luna; using its default effort, Medium.',
    );
  });

  it('says nothing when the model offers it, has no known levels, or no effort is saved', () => {
    expect(effortFallback('ultra', capabilities, null)).toBeNull();
    expect(effortFallback('ultra', capabilities, 'gpt-9')).toBeNull();
    expect(effortFallback(null, capabilities, 'gpt-6-luna')).toBeNull();
  });
});

describe('fast mode per model', () => {
  const capabilities = {
    defaultModel: 'sol',
    models: [
      { id: 'sol', label: 'Sol', description: null, fast: true },
      { id: 'luna', label: 'Luna', description: null, fast: false },
      { id: 'terra', label: 'Terra', description: null },
    ],
  };

  it('is offered only for a model known to support it', () => {
    expect(offersFast(capabilities, 'sol')).toBe(true);
    expect(offersFast(capabilities, 'luna')).toBe(false);
    expect(offersFast(capabilities, 'terra')).toBe(false);
    expect(offersFast({ ...capabilities, runsUnlistedModels: true }, 'unlisted')).toBe(false);
  });

  it('follows the default model when the chat has none of its own', () => {
    expect(offersFast(capabilities, null)).toBe(true);
    expect(offersFast({ ...capabilities, defaultModel: 'luna' }, 'default')).toBe(false);
    expect(offersFast(undefined, 'sol')).toBe(false);
  });
});

describe('fast mode for a pinned model the agent no longer lists', () => {
  const capabilities = {
    defaultModel: 'opus',
    models: [
      { id: 'opus', label: 'Opus 5.5', description: null, fast: true },
      { id: 'fable', label: 'Fable 5.2', description: null, cardIds: ['claude-fable-5-2'] },
      {
        id: 'sonnet',
        label: 'Sonnet 5.5',
        description: null,
        fast: true,
        cardIds: ['claude-sonnet-5-5'],
      },
    ],
  };
  const claude = { ...capabilities, runsUnlistedModels: true };

  it('follows the listed model with the same card, since that is what runs', () => {
    expect(offersFast(claude, 'claude-sonnet-5-5')).toBe(true);
    expect(offersFast(claude, 'claude-sonnet-5-5[1m]')).toBe(true);
    expect(offersFast(claude, 'claude-fable-5-2')).toBe(false);
  });

  it('is not offered for a pin that runs as typed, whatever the default model offers', () => {
    expect(offersFast(claude, 'claude-opus-4-1')).toBe(false);
  });

  it('follows the default model for an agent that runs its default instead of the pin', () => {
    expect(offersFast(capabilities, 'gone-model')).toBe(true);
    expect(offersFast({ ...capabilities, defaultModel: 'fable' }, 'gone-model')).toBe(false);
  });

  it('keeps listed picks and the default as they were', () => {
    expect(offersFast(claude, 'opus')).toBe(true);
    expect(offersFast(claude, 'fable')).toBe(false);
    expect(offersFast(claude, null)).toBe(true);
    expect(offersFast(claude, 'default')).toBe(true);
  });
});
