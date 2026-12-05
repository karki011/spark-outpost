import { describe, expect, it } from 'vitest';
import { codexCatalogFacts, readCodexModelFacts } from './codex-model-facts.ts';

const levels = (...efforts: string[]) => efforts.map((effort) => ({ effort, description: '' }));

const catalog = {
  models: [
    {
      slug: 'gpt-6.2-sol',
      display_name: 'GPT-6.2-Sol',
      default_reasoning_level: 'low',
      supported_reasoning_levels: levels('low', 'medium', 'ultra'),
      visibility: 'list',
      upgrade: null,
      base_instructions: 'long text Spark never keeps',
    },
    {
      slug: 'gpt-5.6-sol',
      default_reasoning_level: 'low',
      supported_reasoning_levels: levels('low', 'high'),
      visibility: 'list',
      upgrade: {
        model: 'gpt-6.2-sol',
        migration_markdown: 'GPT-5.6 Sol retires on December 23, 2026.',
        retirement_at: '2026-12-23T20:00:00Z',
      },
    },
    { slug: 'codex-auto-review', visibility: 'hide', default_reasoning_level: 'medium' },
    { slug: '', visibility: 'list' },
  ],
};

describe('the Codex model catalog', () => {
  it('keeps each listed model’s levels, default, retirement day and successor', () => {
    expect(codexCatalogFacts(JSON.stringify(catalog))).toEqual({
      'gpt-6.2-sol': { efforts: ['low', 'medium', 'ultra'], defaultEffort: 'low' },
      'gpt-5.6-sol': {
        efforts: ['low', 'high'],
        defaultEffort: 'low',
        retiresOn: '2026-12-23',
        successor: 'gpt-6.2-sol',
      },
    });
  });

  it('reads nothing from output that is not a catalog', () => {
    expect(codexCatalogFacts('not json')).toBeNull();
    expect(codexCatalogFacts('{"data": []}')).toBeNull();
  });

  it('reads nothing when the CLI fails or cannot start', async () => {
    const failed = async () => ({ code: 1, stdout: '', stderr: 'unknown command' });
    expect(await readCodexModelFacts('/bin/codex', failed)).toBeNull();
    const missing = () => Promise.reject(new Error('ENOENT'));
    expect(await readCodexModelFacts('/bin/codex', missing)).toBeNull();
  });
});

describe('fast mode in the Codex catalog', () => {
  it('reads it from each model’s extra speed tiers', () => {
    const facts = codexCatalogFacts(
      JSON.stringify({
        models: [
          { slug: 'quick', visibility: 'list', additional_speed_tiers: ['fast'] },
          { slug: 'steady', visibility: 'list', additional_speed_tiers: [] },
          { slug: 'unsaid', visibility: 'list' },
          { slug: 'odd', visibility: 'list', additional_speed_tiers: 'fast' },
        ],
      }),
    );
    expect(facts).toEqual({ quick: { fast: true }, steady: { fast: false }, unsaid: {} });
  });
});
