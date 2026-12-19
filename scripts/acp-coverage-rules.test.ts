import { describe, expect, it } from 'vitest';
import {
  listV2Surfaces,
  renderV2Block,
  summaryTable,
  v2Problems,
  v2Rows,
  type JsonSchema,
  type SchemaFile,
  type V2StatusFile,
} from './acp-coverage-rules.ts';

const tagged = (key: string, values: string[]): JsonSchema => ({
  anyOf: [
    ...values.map((value) => ({ properties: { [key]: { const: value } } })),
    { title: 'other', properties: { [key]: {} } },
  ],
});

function schema(extra: {
  agentMethods?: string[];
  updates?: string[];
  states?: string[];
  sides?: Record<string, string[]>;
}): SchemaFile {
  const methods = (names: string[]) => Object.fromEntries(names.map((name) => [name, {}]));
  return {
    'x-methods': {
      agent: methods(['session/prompt', ...(extra.agentMethods ?? [])]),
      client: methods(['session/update']),
      ...Object.fromEntries(
        Object.entries(extra.sides ?? {}).map(([side, names]) => [side, methods(names)]),
      ),
    },
    $defs: {
      SessionUpdate: tagged('sessionUpdate', ['state_update', ...(extra.updates ?? [])]),
      StateUpdate: tagged('state', ['running', 'idle', ...(extra.states ?? [])]),
      IdleStateUpdate: tagged('stopReason', ['end_turn']),
      ToolCallStatus: { anyOf: [{ const: 'pending' }, { title: 'other' }] },
      BackgroundWork: tagged('type', ['terminal']),
    },
  };
}

const stable = schema({});
const preview = {
  agentMethods: ['session/fork'],
  updates: ['cursor_update'],
  sides: { proxy: ['proxy/initialize'], relay: ['relay/open'] },
};
const unstable = schema(preview);

function covered(ids: string[]): V2StatusFile {
  return Object.fromEntries(ids.map((id) => [id, { status: 'handled' as const, note: 'Kept.' }]));
}

const allIds = listV2Surfaces(stable, unstable).map((surface) => surface.id);

describe('listV2Surfaces', () => {
  it('lists every method, update kind, state, stop reason, tool status and background type', () => {
    expect(listV2Surfaces(stable, stable).map((surface) => surface.id)).toEqual([
      'agent-method:session/prompt',
      'client-method:session/update',
      'session-update:state_update',
      'session-update:other',
      'session-state:running',
      'session-state:idle',
      'session-state:other',
      'stop-reason:end_turn',
      'stop-reason:other',
      'tool-call-status:pending',
      'tool-call-status:other',
      'background-item:terminal',
      'background-item:other',
    ]);
  });

  it('marks what only the unstable schema defines', () => {
    const preview = listV2Surfaces(stable, unstable).filter(
      (surface) => surface.layer === 'unstable',
    );
    expect(preview).toEqual([
      {
        id: 'agent-method:session/fork',
        area: 'Agent methods (client → agent)',
        layer: 'unstable',
      },
      { id: 'proxy-method:proxy/initialize', area: 'Proxy methods', layer: 'unstable' },
      { id: 'relay-method:relay/open', area: 'Methods (relay)', layer: 'unstable' },
      { id: 'session-update:cursor_update', area: 'Session updates', layer: 'unstable' },
    ]);
  });

  it('fails when a schema no longer has a tracked union', () => {
    const $defs = Object.fromEntries(
      Object.entries(stable.$defs).filter(([name]) => name !== 'StateUpdate'),
    );
    expect(() => listV2Surfaces({ ...stable, $defs }, unstable)).toThrow(
      'The ACP v2 schema has no $defs.StateUpdate',
    );
  });

  it('fails when a tracked union lists no variants', () => {
    const emptied = { ...stable, $defs: { ...stable.$defs, BackgroundWork: {} } };
    expect(() => listV2Surfaces(emptied, unstable)).toThrow(
      '$defs.BackgroundWork of the ACP v2 schema lists no variants',
    );
  });

  it('fails when a schema has no method list', () => {
    const bare: SchemaFile = { $defs: stable.$defs };
    expect(() => listV2Surfaces(bare, unstable)).toThrow('The ACP v2 schema has no x-methods');
  });
});

describe('v2Problems', () => {
  it('passes when every item has an entry with a note', () => {
    expect(v2Problems(listV2Surfaces(stable, unstable), covered(allIds))).toEqual([]);
  });

  it('reports an item the schema gained', () => {
    const grown = schema({ states: ['requires_action'] });
    expect(v2Problems(listV2Surfaces(grown, unstable), covered(allIds))).toEqual([
      'No v2 entry for session-state:requires_action (Session states, stable schema)',
    ]);
  });

  it('reports an item only the unstable schema gained', () => {
    const grown = schema({ ...preview, updates: ['cursor_update', 'session_rewound'] });
    expect(v2Problems(listV2Surfaces(stable, grown), covered(allIds))).toEqual([
      'No v2 entry for session-update:session_rewound (Session updates, unstable schema)',
    ]);
  });

  it('reports an entry for an item the schema no longer has', () => {
    const coverage = covered([...allIds, 'session-update:current_mode_update']);
    expect(v2Problems(listV2Surfaces(stable, unstable), coverage)).toEqual([
      'v2 entry session-update:current_mode_update is in neither v2 schema of the pinned SDK',
    ]);
  });

  it('reports an entry without a one-line note', () => {
    const coverage: V2StatusFile = {
      ...covered(allIds),
      'session-state:idle': { status: 'translated' },
      'session-state:running': { status: 'handled', note: '  ' },
      'stop-reason:end_turn': { status: 'handled', note: 'First line.\nSecond line.' },
    };
    expect(v2Problems(listV2Surfaces(stable, unstable), coverage)).toEqual([
      'v2 entry session-state:running needs a one-line note',
      'v2 entry session-state:idle needs a one-line note',
      'v2 entry stop-reason:end_turn needs a one-line note',
    ]);
  });

  it('reports a note split by a carriage return', () => {
    const coverage: V2StatusFile = {
      ...covered(allIds),
      'stop-reason:end_turn': { status: 'handled', note: 'First line.\rSecond line.' },
    };
    expect(v2Problems(listV2Surfaces(stable, unstable), coverage)).toEqual([
      'v2 entry stop-reason:end_turn needs a one-line note',
    ]);
  });
});

describe('renderV2Block', () => {
  const surfaces = listV2Surfaces(stable, unstable);
  const coverage: V2StatusFile = {
    ...covered(allIds),
    'session-update:cursor_update': { status: 'missing', note: 'Dropped | not shown.' },
    'session-state:idle': {
      status: 'translated',
      where: 'apps/server/src/agents/acp/v2/stream.ts, apps/server/src/workflow/run.ts',
      note: 'Ends the turn.',
    },
  };
  const block = renderV2Block(v2Rows(surfaces, coverage), '9.9.9');

  it('names the SDK version the tables were generated from', () => {
    expect(block).toContain('`@agentclientprotocol/sdk` 9.9.9');
  });

  it('counts statuses per area and in total', () => {
    expect(block).toContain('| Session states | 2 | 1 | 0 | 0 | 3 |');
    expect(block).toContain('| Session updates | 2 | 0 | 0 | 1 | 3 |');
    expect(block).toContain(`| **Total** | ${allIds.length - 2} | 1 | 0 | 1 | ${allIds.length} |`);
  });

  it('writes one row per item with its schema, status, paths and note', () => {
    expect(block).toContain(
      '| `session-state:idle` | stable | translated | `v2/stream.ts`, `apps/server/src/workflow/run.ts` | Ends the turn. |',
    );
    expect(block).toContain(
      '| `session-update:cursor_update` | unstable | missing | — | Dropped \\| not shown. |',
    );
  });

  it('leaves out an item that has no entry yet', () => {
    const partial = renderV2Block(v2Rows(surfaces, covered(['session-state:idle'])), '9.9.9');
    expect(partial).toContain('| **Total** | 1 | 0 | 0 | 0 | 1 |');
    expect(partial).not.toContain('session-state:running');
  });
});

describe('summaryTable', () => {
  it('uses the status names it is given as columns', () => {
    const rows = [
      { id: 'a', area: 'Area', entry: { status: 'on' as const } },
      { id: 'b', area: 'Area', entry: { status: 'off' as const } },
    ];
    expect(summaryTable(rows, ['on', 'off'])).toEqual([
      '| Area | on | off | Total |',
      '| --- | ---: | ---: | ---: |',
      '| Area | 1 | 1 | 2 |',
      '| **Total** | 1 | 1 | 2 |',
    ]);
  });

  it('reports a note split by a carriage return', () => {
    const coverage: V2StatusFile = {
      ...covered(allIds),
      'stop-reason:end_turn': { status: 'handled', note: 'First line.\rSecond line.' },
    };
    expect(v2Problems(listV2Surfaces(stable, unstable), coverage)).toEqual([
      'v2 entry stop-reason:end_turn needs a one-line note',
    ]);
  });
});
