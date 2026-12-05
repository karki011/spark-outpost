import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelCard, ModelCardView, ModelStat } from '@spark-outpost/contracts';
import {
  cardsNote,
  cliLine,
  ALL_PROVIDERS,
  benchmarkBadge,
  blurbLine,
  effortRange,
  fullPrice,
  listEntries,
  listModels,
  modelFacts,
  orderModels,
  readSavedProvider,
  retirementDetail,
  retirementTag,
  rowPrice,
  shownProvider,
  shownUncarded,
  uncardedNote,
  UNCARDED_SHOWN,
  staleNote,
  writeSavedProvider,
} from './model-list.ts';

const card = (overrides: Partial<ModelCard>): ModelCard => ({
  provider: 'claude',
  id: 'claude-sonnet-5',
  label: 'Sonnet 5',
  match: { ids: [], labels: [] },
  tier: 'mid',
  price: {
    inputPerMillion: 2,
    cachedInputPerMillion: 0.2,
    cacheWritePerMillion: null,
    outputPerMillion: 10,
    note: '',
  },
  contextTokens: 200_000,
  maxOutputTokens: 64_000,
  speed: 'fast',
  reasoning: {
    mode: 'effort',
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
    note: '',
  },
  strengths: [],
  weakSpots: [],
  blurb: 'b',
  knowledgeCutoff: '2026-01',
  retiresNotBefore: null,
  sources: [{ url: 'x', checkedAt: '2026-09-01' }],
  ...overrides,
});

const stat = (overrides: Partial<ModelStat>): ModelStat => ({
  source: 'benchmark',
  round: 'baseline',
  measuredOn: '2026-09-26',
  file: 'f.json',
  provider: 'claude',
  model: 'claude-sonnet-5',
  agentModel: 'sonnet',
  effort: 'medium',
  role: 'direct',
  category: 'fix',
  n: 4,
  passed: 3,
  meanCostUsd: 0.1,
  costSource: 'reported',
  meanWallMs: 20_000,
  sharedCredit: 0,
  ...overrides,
});

const view = (cardOverrides: Partial<ModelCard>, stats: ModelStat[] = []): ModelCardView => ({
  card: card(cardOverrides),
  offered: true,
  legacy: null,
  fast: false,
  isDefault: false,
  staleness: {
    checkedDaysAgo: 1,
    checkStale: false,
    factsExpired: false,
    retiring: false,
    retired: false,
  },
  jevText: '',
  stats,
});

describe('model list', () => {
  it('says that Spark picks no model', () => {
    const note = cardsNote('2026-10-01');
    expect(note).toBe(
      'Vendor facts checked 2026-10-01. Spark picks no model: a chat runs your default model until it picks another.',
    );
    expect(note).not.toMatch(/rules pick|Jev/);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('orders models from small to frontier and puts the ones on their way out last', () => {
    const retiring = view({ id: 'old', tier: 'small' });
    retiring.staleness = { ...retiring.staleness, retiring: true };
    const models = [
      view({ id: 'frontier', tier: 'frontier' }),
      retiring,
      view({ id: 'top', tier: 'top' }),
      view({ id: 'small', tier: 'small' }),
      view({ id: 'mid', tier: 'mid' }),
    ];
    expect(orderModels(models).map((model) => model.card.id)).toEqual([
      'small',
      'mid',
      'top',
      'frontier',
      'old',
    ]);
  });

  it('keeps the models the agent does not offer apart from the ones it does', () => {
    const lists = listModels([
      { ...view({ id: 'frontier', tier: 'frontier' }), offered: false },
      view({ id: 'top', tier: 'top' }),
      { ...view({ id: 'small', tier: 'small' }), offered: false },
      view({ id: 'mid', tier: 'mid' }),
    ]);
    expect(lists.offered.map((model) => model.card.id)).toEqual(['mid', 'top']);
    expect(lists.notOffered.map((model) => model.card.id)).toEqual(['small', 'frontier']);
  });

  it('gives each row its blurb as a sentence and its price in and out', () => {
    expect(blurbLine(card({ blurb: 'everyday coding and agentic tool use' }))).toBe(
      'Everyday coding and agentic tool use',
    );
    expect(rowPrice(card({}))).toBe('In $2 · Out $10');
    expect(rowPrice(card({ price: null }))).toBeNull();
  });

  it('lists the secondary facts for the details panel', () => {
    const now = Date.parse('2026-09-28T12:00:00Z');
    expect(modelFacts(card({ retiresNotBefore: '2027-06-30' }), now)).toEqual([
      ['Size', 'Mid'],
      ['Price', '$2 in · $0.2 cached · $10 out per million tokens'],
      ['Context', '200K · 64K max output'],
      ['Speed', 'fast'],
      ['Effort', 'low–high (default medium)'],
      ['Knowledge', '2026-01'],
      ['Retirement', 'Retires 2027-06-30'],
    ]);
    expect(fullPrice(card({ price: null }))).toBe('No price listed');
    expect(modelFacts(card({}), now).map(([label]) => label)).not.toContain('Retirement');
    expect(effortRange(card({}))).toBe('low–high');
    expect(effortRange(card({ reasoning: { ...card({}).reasoning, efforts: [] } }))).toBe('none');
  });

  it('notes stale facts briefly on the row and in full in the details', () => {
    expect(staleNote(view({}))).toBeNull();
    const stale = view({});
    stale.staleness = { ...stale.staleness, checkStale: true, checkedDaysAgo: 40 };
    expect(staleNote(stale)).toEqual({
      short: 'Checked 40 days ago',
      full: 'Checked 40 days ago',
    });
    stale.staleness = { ...stale.staleness, factsExpired: true };
    expect(staleNote(stale)).toEqual({
      short: 'Facts out of date',
      full: 'Facts are over 120 days old: Jev no longer sees its price',
    });
  });

  it('badges the best pass rate and keeps the cost and work for its tooltip', () => {
    expect(benchmarkBadge(view({}))).toBeNull();
    const badge = benchmarkBadge(
      view({}, [
        stat({}),
        stat({ category: 'plan', role: 'architect', n: 2, passed: 2, meanCostUsd: 0.25 }),
      ]),
    );
    expect(badge).toEqual({
      ratio: '2/2',
      text: '2/2 passed',
      detail: 'Best at plan as Architect · medium, $0.250 mean',
      anecdotal: true,
    });
  });

  it('tags a retirement only when it is near', () => {
    const now = Date.parse('2026-09-28T12:00:00Z');
    expect(retirementTag(view({}), now)).toBeNull();
    expect(retirementTag(view({ retiresNotBefore: '2027-06-30' }), now)).toBeNull();
    expect(retirementTag(view({ retiresNotBefore: '2026-12-01' }), now)).toBe('Retiring Dec 1');
    expect(
      retirementTag(view({ tier: 'frontier', retiresNotBefore: '2027-09-01' }), now),
    ).toBeNull();
    expect(retirementTag(view({ tier: 'small', retiresNotBefore: '2026-10-15' }), now)).toBe(
      'Retiring Oct 15',
    );
    expect(retirementTag(view({ retiresNotBefore: '2027-01-10' }), Date.parse('2026-12-01'))).toBe(
      'Retiring Jan 10, 2027',
    );
    expect(retirementDetail(card({ retiresNotBefore: '2027-06-30' }), now)).toBe(
      'Retires 2027-06-30',
    );
    expect(retirementDetail(card({}), now)).toBeNull();
  });

  it('says retired once the date has passed or the card is marked retired', () => {
    const after = Date.parse('2026-10-16T00:00:00Z');
    const haiku = { tier: 'small' as const, retiresNotBefore: '2026-10-15' };
    expect(retirementTag(view(haiku), Date.parse('2026-10-15T23:00:00Z'))).toBe('Retiring Oct 15');
    expect(retirementTag(view(haiku), after)).toBe('Retired Oct 15');
    expect(retirementDetail(card(haiku), after)).toBe('Retired 2026-10-15');
    const marked = { retiresNotBefore: '2026-11-01', retired: true };
    expect(retirementTag(view(marked), Date.parse('2026-09-28T12:00:00Z'))).toBe('Retired Nov 1');
    expect(retirementDetail(card({ retired: true }), after)).toBe('Retired');
  });

  it('remembers the provider filter and falls back to all when storage or provider is gone', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    expect(readSavedProvider()).toBe(ALL_PROVIDERS);
    writeSavedProvider('codex');
    expect(readSavedProvider()).toBe('codex');
    expect(shownProvider('codex', ['claude', 'codex'])).toBe('codex');
    expect(shownProvider('gone', ['claude', 'codex'])).toBe(ALL_PROVIDERS);

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readSavedProvider()).toBe(ALL_PROVIDERS);
    expect(() => writeSavedProvider('claude')).not.toThrow();
  });
});

describe('models without a card', () => {
  const labels = (count: number) => Array.from({ length: count }, (_, index) => `M${index + 1}`);

  it('names up to three models and counts the rest', () => {
    expect(uncardedNote(['GPT-7 Nova'])).toMatch(/^No card for GPT-7 Nova: Jev sees/);
    expect(uncardedNote(labels(3))).toMatch(/^No card for M1, M2, M3:/);
    expect(uncardedNote(labels(24))).toMatch(/^No card for 24 models:/);
  });

  it('shows the first few until expanded, and never hides a single row', () => {
    expect(shownUncarded(labels(UNCARDED_SHOWN + 1), false)).toHaveLength(UNCARDED_SHOWN + 1);
    expect(shownUncarded(labels(24), false)).toEqual(labels(UNCARDED_SHOWN));
    expect(shownUncarded(labels(24), true)).toHaveLength(24);
  });
});

describe('models the user added', () => {
  it('sit among the other models by size, after a model of the same size and before one on its way out', () => {
    const retiring = view({ id: 'old', tier: 'small' });
    retiring.staleness = { ...retiring.staleness, retiring: true };
    const offered = [
      view({ id: 'small', tier: 'small' }),
      view({ id: 'top', tier: 'top' }),
      retiring,
    ];
    const added = [
      { id: 'mine-frontier', label: 'Mine F', tier: 'frontier' as const, note: '' },
      { id: 'mine-small', label: 'Mine S', tier: 'small' as const, note: 'n' },
    ];
    const ids = listEntries(offered, added).map((entry) =>
      entry.kind === 'card' ? entry.view.card.id : entry.model.id,
    );
    expect(ids).toEqual(['small', 'mine-small', 'top', 'mine-frontier', 'old']);
  });
});

describe('legacy models and the installed CLI', () => {
  const current = view({ id: 'new-top', tier: 'top' });
  const legacy = { ...view({ id: 'old-small', tier: 'small' }), legacy: 'Legacy' };
  const missing = { ...view({ id: 'unlisted' }), offered: false };

  it('lists a legacy model after the current ones, whatever its size', () => {
    expect(orderModels([legacy, current]).map((model) => model.card.id)).toEqual([
      'new-top',
      'old-small',
    ]);
  });

  it('names the installed version when it is out of date', () => {
    const cli = { command: 'codex', version: '0.150.0', outdated: true };
    expect(cliLine('Codex', cli, [current])).toBe(
      'Codex 0.150.0 is installed. Updating Codex (codex update) may add models.',
    );
  });

  it('shows the line when a card that is not retired has no offered model', () => {
    const cli = { command: 'codex', version: '0.174.0', outdated: false };
    expect(cliLine('Codex', cli, [current])).toBeNull();
    expect(cliLine('Codex', cli, [current, missing])).toContain('Codex 0.174.0 is installed.');
    const retired = { ...missing, staleness: { ...missing.staleness, retired: true } };
    expect(cliLine('Codex', cli, [current, retired])).toBeNull();
  });

  it('leaves the version out when it could not be read, and says nothing with no CLI facts', () => {
    const unknown = { command: 'codex', version: null, outdated: false };
    expect(cliLine('Codex', unknown, [missing])).toBe(
      'Updating Codex (codex update) may add models.',
    );
    expect(cliLine('Claude', null, [missing])).toBeNull();
  });
});
