import { chooseWorkers } from './routing.ts';
import { describe, expect, it } from 'vitest';
import type { ProviderCapabilities } from '@spark-outpost/contracts';
import { FAKE_CLAUDE_MODES, FAKE_CODEX_MODES } from '../providers/fake.ts';
import { proposedAboveOwnMode } from './mode-cap.ts';
import {
  folderMissing,
  planThreads,
  startChoices,
  type PlanAgent,
  type PlanFacts,
  type PlanParent,
  type PlanPiece,
} from './plan.ts';
import { modeChoices } from './proposed-mode.ts';

const SHOP = '30000000-0000-4000-8000-000000000001';
const SITE = '30000000-0000-4000-8000-000000000002';

function capabilities(
  provider: 'claude' | 'codex',
  modes: ProviderCapabilities['modes'],
  defaultMode: string,
): ProviderCapabilities {
  return {
    provider,
    models: [],
    efforts: [],
    defaultModel: null,
    modes,
    defaultMode,
    options: [],
    capturedAt: '2026-11-20T10:00:00.000Z',
  };
}

const claude: PlanAgent = {
  id: 'claude',
  name: 'Claude',
  models: [
    { id: 'opus', label: 'Opus 4.5' },
    { id: 'sonnet', label: 'Sonnet 4.5' },
  ],
  efforts: ['low', 'medium', 'high'],
  modes: modeChoices('claude', FAKE_CLAUDE_MODES),
  capabilities: capabilities('claude', FAKE_CLAUDE_MODES, 'default'),
};

const codex: PlanAgent = {
  id: 'codex',
  name: 'Codex',
  models: [{ id: 'gpt-5', label: 'GPT-5' }],
  efforts: ['minimal', 'medium'],
  modes: modeChoices('codex', FAKE_CODEX_MODES),
  capabilities: capabilities('codex', FAKE_CODEX_MODES, 'agent'),
};

const parent: PlanParent = {
  projectId: SHOP,
  provider: 'claude',
  model: 'opus',
  effort: 'high',
  agentMode: 'auto',
  level: 'full-auto',
  posture: 'auto',
};

function facts(overrides: Partial<PlanFacts> = {}): PlanFacts {
  let next = 0;
  return {
    parent,
    projects: [
      { id: SHOP, name: 'shop', folderExists: true },
      { id: SITE, name: 'site', folderExists: true },
    ],
    agents: [claude, codex],
    existingTitles: [],
    newId: () => `id-${(next += 1)}`,
    ...overrides,
  };
}

function piece(title: string, plan: Partial<PlanPiece> = {}): PlanPiece {
  return { title, task: `Build ${title}.`, startsAfter: [], ...plan };
}

function plan(pieces: PlanPiece[], overrides: Partial<PlanFacts> = {}) {
  const result = planThreads(pieces, facts(overrides));
  if (result.kind === 'refusal') throw new Error(result.message);
  return result.pieces;
}

function refusal(pieces: PlanPiece[], overrides: Partial<PlanFacts> = {}): string {
  const result = planThreads(pieces, facts(overrides));
  return result.kind === 'refusal' ? result.message : '';
}

describe('a plan of threads', () => {
  it('copies the parent chat’s project, agent, model, effort, mode and autonomy', () => {
    expect(plan([piece('Orders API')])).toEqual([
      {
        conversationId: 'id-1',
        title: 'Orders API',
        task: 'Build Orders API.',
        project: { id: SHOP, name: 'shop' },
        provider: 'claude',
        agentName: 'Claude',
        model: 'opus',
        effort: 'high',
        agentMode: 'auto',
        level: 'full-auto',
        sameAsParent: true,
        stackedOn: null,
        startsAfter: [],
      },
    ]);
  });

  it('takes the choices the agent makes per piece, by id or by name', () => {
    const [web] = plan([
      piece('Web', {
        project: 'Site',
        model: 'Sonnet 4.5',
        effort: 'LOW',
        mode: 'Accept edits',
        autonomy: 'hands-off',
      }),
    ]);
    expect(web).toMatchObject({
      project: { id: SITE, name: 'site' },
      model: 'sonnet',
      effort: 'low',
      agentMode: 'acceptEdits',
      level: 'hands-off',
      sameAsParent: false,
    });
  });

  it('links pieces by title, with a stack implying the wait', () => {
    const [api, web, docs] = plan([
      piece('Orders API'),
      piece('Orders page', { stackedOn: 'orders api', startsAfter: ['Orders API'] }),
      piece('Docs', { startsAfter: ['Orders API', 'Orders page', 'Orders API'] }),
    ]);
    expect(api).toMatchObject({ stackedOn: null, startsAfter: [] });
    expect(web).toMatchObject({ stackedOn: 'id-1', startsAfter: [] });
    expect(docs).toMatchObject({ stackedOn: null, startsAfter: ['id-1', 'id-2'] });
  });

  it('refuses a title used twice, in the call or by an earlier thread', () => {
    expect(refusal([piece('Web'), piece('web')])).toContain('“web” is used by more than one piece');
    expect(refusal([piece('Web')], { existingTitles: ['WEB'] })).toContain(
      'already has a thread called “Web”',
    );
  });

  it('refuses a wait on a piece that is not in the call, or on itself', () => {
    expect(refusal([piece('Web', { startsAfter: ['API'] })])).toBe(
      '“Web” waits for “API”, which is not a piece in this call.',
    );
    expect(refusal([piece('Web', { stackedOn: 'Web' })])).toBe('“Web” cannot wait for itself.');
  });

  it('refuses pieces that wait for each other, naming the loop', () => {
    const message = refusal([
      piece('A', { startsAfter: ['C'] }),
      piece('B', { stackedOn: 'A' }),
      piece('C', { startsAfter: ['B'] }),
      piece('D'),
    ]);
    expect(message).toBe(
      'These pieces wait for each other: “A” → “C” → “B” → “A”. Remove one stackedOn or startsAfter.',
    );
  });

  it('stacks only inside one repository', () => {
    expect(refusal([piece('API'), piece('Web', { project: 'site', stackedOn: 'API' })])).toContain(
      '“Web” can be stacked on “API” only in the same repository',
    );
    expect(
      plan([piece('API'), piece('Web', { project: 'site', startsAfter: ['API'] })]),
    ).toHaveLength(2);
  });

  it('takes a model’s full id for the alias that runs it', () => {
    const current: PlanAgent = {
      ...claude,
      models: [
        { id: 'default', label: 'Default (recommended)' },
        { id: 'opus', label: 'Opus 5.5' },
        { id: 'haiku', label: 'Haiku 5.5' },
      ],
    };
    const pieces = plan(
      [piece('Web', { model: 'claude-haiku-5-5' }), piece('API', { model: 'claude-opus-5-5' })],
      { agents: [current, codex] },
    );
    expect(pieces.map((item) => item.model)).toEqual(['haiku', 'opus']);
    expect(refusal([piece('Web', { model: 'claude-haiku-4-5' })], { agents: [current] })).toBe(
      '“Web”: Claude has no model called claude-haiku-4-5. Models: default, opus, haiku.',
    );
  });

  it('takes a full id for an alias offered with a context size, but not another generation', () => {
    const current: PlanAgent = {
      ...claude,
      models: [
        { id: 'default', label: 'Default (recommended)' },
        { id: 'opus[1m]', label: 'Opus 5.5 (1M context)' },
        { id: 'sonnet[1m]', label: 'Sonnet 5 (1M context)' },
      ],
    };
    const pieces = plan([piece('API', { model: 'claude-opus-5-5' })], { agents: [current] });
    expect(pieces.map((item) => item.model)).toEqual(['opus[1m]']);
    expect(refusal([piece('Web', { model: 'claude-sonnet-5-5' })], { agents: [current] })).toMatch(
      /has no model called claude-sonnet-5-5/,
    );
  });

  it('refuses a project that does not exist or whose folder is gone', () => {
    expect(refusal([piece('Web', { project: 'blog' })])).toBe(
      '“Web”: no camp called blog. Camps: shop, site.',
    );
    const projects = [{ id: SHOP, name: 'shop', folderExists: false }];
    expect(refusal([piece('Web')], { projects })).toBe(folderMissing('shop'));
  });

  it('refuses an agent, model, effort or mode the provider does not offer', () => {
    expect(refusal([piece('Web', { agent: 'gemini' })])).toBe(
      '“Web”: gemini is not a connected agent. Agents: claude, codex.',
    );
    expect(refusal([piece('Web', { model: 'haiku' })])).toBe(
      '“Web”: Claude has no model called haiku. Models: opus, sonnet.',
    );
    expect(refusal([piece('Web', { effort: 'max' })])).toBe(
      '“Web”: Claude has no effort called max. Efforts: low, medium, high.',
    );
    expect(refusal([piece('Web', { mode: 'Turbo' })])).toContain(
      '“Web”: "Turbo" is not a mode of this agent. Modes: Manual (default)',
    );
  });
});

describe('the mode cap', () => {
  it('refuses the whole call for a proposed mode above the parent’s', () => {
    const message = refusal([piece('API'), piece('Web', { mode: 'bypassPermissions' })]);
    expect(message).toBe(proposedAboveOwnMode('“Web”'));
    expect(
      plan([piece('Web', { mode: 'bypassPermissions' })], {
        parent: { ...parent, agentMode: 'bypassPermissions', posture: 'full_access' },
      })[0]?.agentMode,
    ).toBe('bypassPermissions');
  });

  it('refuses another agent’s proposed mode that asks less often', () => {
    const asking = { ...parent, agentMode: 'default', posture: 'asks' as const };
    expect(
      refusal([piece('Web', { agent: 'codex', mode: 'Full access' })], { parent: asking }),
    ).toBe(proposedAboveOwnMode('“Web”'));
  });

  it('maps an inherited mode down for another agent, and drops the parent’s model', () => {
    const asking = { ...parent, agentMode: 'default', posture: 'asks' as const };
    const [web] = plan([piece('Web', { agent: 'codex' })], { parent: asking });
    expect(web).toMatchObject({
      provider: 'codex',
      agentName: 'Codex',
      model: null,
      agentMode: 'ask-every-action',
      sameAsParent: false,
    });
    const [auto] = plan([piece('Web', { agent: 'Codex' })]);
    expect(auto?.agentMode).toBeNull();
  });

  it('keeps the parent’s own mode for its own agent, whatever it is', () => {
    const bypass = { ...parent, agentMode: 'bypassPermissions', posture: 'full_access' as const };
    expect(plan([piece('Web')], { parent: bypass })[0]?.agentMode).toBe('bypassPermissions');
  });
});

describe('effort', () => {
  it('falls back to the first offered effort when the parent’s is not offered', () => {
    expect(plan([piece('Web', { agent: 'codex' })])[0]?.effort).toBe('minimal');
    const medium = { ...parent, effort: 'medium' };
    expect(plan([piece('Web', { agent: 'codex' })], { parent: medium })[0]?.effort).toBe('medium');
  });

  it('stays the agent’s default when the parent has none', () => {
    expect(plan([piece('Web')], { parent: { ...parent, effort: null } })[0]?.effort).toBeNull();
  });
});

describe('the agent’s own default', () => {
  it('starts a piece set to null on the agent’s default, not the parent’s choice', () => {
    expect(plan([piece('Web', { agent: 'claude', model: null, effort: null })])[0]).toMatchObject({
      model: null,
      effort: null,
    });
    expect(plan([piece('Web', { agent: 'claude' })])[0]).toMatchObject({
      model: 'opus',
      effort: 'high',
    });
  });

  it('keeps a model whose id is default as that model', () => {
    const offersDefault = {
      ...claude,
      models: [{ id: 'default', label: 'Default (recommended)' }, ...claude.models],
    };
    const pieces = plan([piece('Web', { model: 'default', effort: 'low' })], {
      agents: [offersDefault, codex],
    });
    expect(pieces[0]).toMatchObject({ model: 'default', effort: 'low' });
  });

  it('refuses default as a name when the agent offers no model or effort called that', () => {
    expect(refusal([piece('Web', { model: 'default' })])).toBe(
      '“Web”: Claude has no model called default. Models: opus, sonnet.',
    );
    expect(refusal([piece('Web', { effort: 'default' })])).toBe(
      '“Web”: Claude has no effort called default. Efforts: low, medium, high.',
    );
  });
});

describe('the choices a piece starts with after the card', () => {
  const [web] = plan([piece('Web')]);

  it('keeps an offered model and effort', () => {
    expect(startChoices({ ...web!, model: 'sonnet', effort: 'low' }, claude)).toEqual({
      model: 'sonnet',
      effort: 'low',
    });
  });

  it('falls back to the first offered effort and refuses a model the agent lacks', () => {
    expect(startChoices({ ...web!, effort: 'max' }, claude)).toEqual({
      model: 'opus',
      effort: 'low',
    });
    expect(startChoices({ ...web!, model: 'gpt-5' }, claude)).toEqual({
      problem: 'Claude has no model called gpt-5.',
    });
  });

  it('refuses an agent that is no longer connected', () => {
    expect(startChoices(web!, undefined)).toEqual({ problem: 'Claude is no longer connected.' });
  });
});

describe('automatic worker selection', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const at = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  const task = piece('check', { tier: 'light' });
  const roster = facts({
    agents: [claude, codex].map((agent) => {
      const model = agent.models[0]!;
      return {
        ...agent,
        tiers: [
          {
            tier: 'light' as const,
            chosen: null,
            suggested: model.id,
            model: { ...model, cardId: null },
          },
        ],
      };
    }),
  });
  const reading = {
    window: 'five_hour' as const,
    usedPercent: 91,
    observedAt: at(0),
    resetsAt: at(60),
    limited: false,
  };
  function pick(window: typeof reading & { estimatedLimitAt?: string }) {
    return chooseWorkers(
      [task],
      roster,
      [{ provider: 'claude', windows: [window], extraUsage: null }],
      [],
      now,
    )[0]!;
  }
  it('shares ties, asks another provider for review and respects explicit choices', () => {
    const assignments = chooseWorkers(
      [
        task,
        task,
        { ...task, purpose: 'review' },
        { ...task, agent: 'claude' },
        { ...task, model: 'sonnet' },
      ],
      roster,
      [],
      [],
      now,
    );
    expect(assignments.map((p) => p.agent)).toEqual([
      'claude',
      'codex',
      'codex',
      'claude',
      undefined,
    ]);
    expect(assignments[4]).toMatchObject({ model: 'sonnet', routing: { automatic: false } });
    expect(assignments[0]?.routing?.reason).not.toContain('%');
  });
  it('uses reported windows and pace only while applicable', () => {
    expect(pick(reading).agent).toBe('codex');
    expect(pick({ ...reading, usedPercent: 40, estimatedLimitAt: at(12) }).agent).toBe('codex');
    expect(pick({ ...reading, observedAt: at(-16) }).agent).toBe('claude');
    expect(pick({ ...reading, limited: true, resetsAt: at(-1) }).agent).toBe('claude');
    expect(pick({ ...reading, limited: true, observedAt: at(-16) }).agent).toBe('codex');
  });
  it('requires enough independent observations for each signal', () => {
    const stats = {
      provider: 'codex',
      model: 'gpt-5',
      tier: 'light',
      purpose: 'check',
      tasks: 20,
      finished: 20,
      rated: 9,
      passed: 9,
      timed: 9,
      meanMs: 50,
      priced: 9,
      meanUsd: 0.02,
      retries: 0,
      handoffs: 0,
    };
    const lead = { ...stats, provider: 'claude', model: 'opus', meanMs: 100, meanUsd: 0.1 };
    const route = (patch: Partial<typeof stats>) =>
      chooseWorkers(
        [task],
        roster,
        [],
        [
          { ...stats, ...patch },
          { ...lead, timed: 10, priced: 10 },
        ],
        now,
      )[0]?.agent;
    expect(route({})).toBe('claude');
    expect(route({ rated: 10 })).toBe('codex');
    expect(route({ timed: 10 })).toBe('codex');
    expect(route({ priced: 10 })).toBe('codex');
  });
});
