import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { capabilitiesFrom } from '../src/agents/acp/capabilities.ts';
import { CODEX_CATALOG, CODEX_CATALOG_VERSION } from '../src/agents/acp/codex-catalog.fixture.ts';
import { codexCatalogFacts } from '../src/agents/acp/codex-model-facts.ts';
import { CLAUDE_FAST_OPTION, CODEX_FAST_OPTION } from '../src/agents/acp/fast-option.ts';
import { CODEX_CLI_EXPECTED } from '../src/agents/acp/installed-cli.ts';
import { modelLifecycle } from '../src/model-cards/model-facts.ts';
import { modelCardsView } from '../src/model-cards/view.ts';

const ADAPTER_VERSION = '2.18.0';
const NOW = new Date('2026-12-05T12:00:00Z');

const require = createRequire(import.meta.url);
const manifestPath = require.resolve('@agentclientprotocol/codex-acp/package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  version: string;
  dependencies: Record<string, string>;
};
const bundle = readFileSync(join(dirname(manifestPath), 'dist', 'index.js'), 'utf8');

function between(start: string, end: string): string {
  const from = bundle.indexOf(start);
  const to = bundle.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`codex-acp no longer has ${start}`);
  return bundle.slice(from, to);
}

interface AppServerModel {
  id: string;
  displayName: string;
  description: string;
}

type ModelOptionBuilder = (
  models: readonly AppServerModel[],
  current: string | null,
) => SessionConfigOption;

function adapterModelOption(): ModelOptionBuilder {
  const source = between(
    '// src/ModelConfigOption.ts',
    'function createReasoningEffortConfigOption',
  );
  return runInNewContext(
    `${source}; (models, current) => createModelConfigOption(models, current, undefined)`,
  ) as ModelOptionBuilder;
}

function listedModels(): AppServerModel[] {
  return CODEX_CATALOG.models
    .filter((model) => model.visibility === 'list')
    .map((model) => ({
      id: model.slug,
      displayName: model.display_name,
      description: model.description,
    }));
}

function codexView() {
  const option = adapterModelOption()(listedModels(), 'gpt-6.2-sol');
  const report = capabilitiesFrom([option]);
  const facts = codexCatalogFacts(JSON.stringify(CODEX_CATALOG)) ?? {};
  const models = report.models.map((model) => ({
    ...model,
    ...modelLifecycle(model, 'codex', facts[model.id]),
  }));
  const view = modelCardsView(
    [
      {
        provider: 'codex',
        connected: true,
        doAvailable: true,
        models,
        defaultModel: report.defaultModel,
      },
    ],
    [],
    NOW,
  ).providers[0]!;
  return { option, report, view };
}

describe(`codex-acp ${ADAPTER_VERSION} and the Codex ${CODEX_CATALOG_VERSION} model catalog`, () => {
  it('is the pinned adapter, built against the Codex version Spark expects', () => {
    expect(manifest.version).toBe(ADAPTER_VERSION);
    expect(manifest.dependencies['@openai/codex']).toBe(`^${CODEX_CLI_EXPECTED}`);
  });

  it('names models without the gpt- prefix, with spaces for hyphens', () => {
    const { option } = codexView();
    const names = option.type === 'select' ? option.options.map((entry) => entry.name) : [];
    expect(names).toEqual([
      '6.2 Sol',
      '6.2 Astra',
      '6.1 Terra',
      '6.1 Sol',
      '6 Astra',
      '6 Sol',
      '6 Luna',
      '5.6 Luna',
    ]);
  });

  it('lists every model Codex lists as offered, legacy ones included and last', () => {
    const { report, view } = codexView();
    expect(report.models.map((model) => model.id)).toEqual([
      'gpt-6.2-sol',
      'gpt-6.2-astra',
      'gpt-6.1-terra',
      'gpt-6.1-sol',
      'gpt-6-astra',
      'gpt-6-luna',
      'gpt-6-sol',
      'gpt-5.6-luna',
    ]);
    const offered = view.models.filter((model) => model.offered);
    expect(offered.map((model) => model.card.id).toSorted()).toEqual(
      report.models.map((model) => model.id).toSorted(),
    );
    expect(view.uncardedModels).toEqual([]);
    expect(offered.filter((model) => model.legacy).map((model) => model.card.id)).toEqual([
      'gpt-6-sol',
      'gpt-5.6-luna',
    ]);
    expect(offered.find((model) => model.card.id === 'gpt-6-sol')?.legacy).toBe('Legacy');
  });

  it('leaves hidden models out of the list', () => {
    const { view } = codexView();
    const missing = view.models.filter((model) => !model.offered).map((model) => model.card.id);
    expect(missing).toEqual(['gpt-5.6-terra', 'gpt-5.6-sol', 'gpt-5.5']);
  });

  it('suggests no legacy model for delegated work', () => {
    const { view } = codexView();
    const suggested = view.delegation.slots.map((slot) => slot.suggested);
    expect(suggested).not.toContain('gpt-6-sol');
    expect(suggested).not.toContain('gpt-5.6-luna');
  });
});

describe('fast mode in the pinned adapters', () => {
  it(`offers Standard and Fast in codex-acp ${ADAPTER_VERSION}`, () => {
    const source = between('// src/FastModeConfig.ts', '// src/SteerLanding.ts');
    type Tiers = { fast: boolean; ultrafast: unknown };
    const adapter = runInNewContext(
      `${source}; ({ SPEED_CONFIG_ID, modelSpeedTiers, createSpeedConfigOption })`,
    ) as {
      SPEED_CONFIG_ID: string;
      modelSpeedTiers: (model: {
        additionalSpeedTiers?: string[];
        serviceTiers?: { id: string }[];
      }) => Tiers;
      createSpeedConfigOption: (tier: null, supported: Tiers) => SessionConfigOption | null;
    };
    expect(adapter.SPEED_CONFIG_ID).toBe(CODEX_FAST_OPTION);
    const supported = adapter.modelSpeedTiers({ serviceTiers: [{ id: 'priority' }] });
    expect(supported.fast).toBe(true);
    expect(adapter.modelSpeedTiers({ additionalSpeedTiers: ['fast'] })).toEqual(supported);
    expect(adapter.createSpeedConfigOption(null, adapter.modelSpeedTiers({}))).toBeNull();
    expect(adapter.createSpeedConfigOption(null, supported)).toMatchObject({
      id: CODEX_FAST_OPTION,
      type: 'select',
      currentValue: 'off',
      options: [{ value: 'off' }, { value: 'fast' }],
    });
  });

  it('reads the same fast tier from the catalog that the adapter reads from Codex', () => {
    const facts = codexCatalogFacts(JSON.stringify(CODEX_CATALOG)) ?? {};
    for (const model of CODEX_CATALOG.models.filter((entry) => entry.visibility === 'list')) {
      expect(facts[model.slug]?.fast).toBe(model.additional_speed_tiers.includes('fast'));
    }
  });

  it(`is the option ${CLAUDE_FAST_OPTION} in claude-agent-acp 0.120.1`, async () => {
    const claudeManifest = require.resolve('@agentclientprotocol/claude-agent-acp/package.json');
    const claude = JSON.parse(readFileSync(claudeManifest, 'utf8')) as { version: string };
    expect(claude.version).toBe('0.120.1');
    const module = (await import(
      join(dirname(claudeManifest), 'dist', 'session-fast-mode.js')
    )) as {
      FAST_MODE_CONFIG_ID: string;
      createFastModeConfigOption: (on: boolean, asBoolean: boolean) => SessionConfigOption;
    };
    expect(module.FAST_MODE_CONFIG_ID).toBe(CLAUDE_FAST_OPTION);
    expect(module.createFastModeConfigOption(true, true)).toMatchObject({
      id: CLAUDE_FAST_OPTION,
      type: 'boolean',
      currentValue: true,
    });
  });
});
