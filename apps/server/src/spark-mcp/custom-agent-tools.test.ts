import { describe, expect, it } from 'vitest';
import { sparkToolPosture } from '@spark-outpost/contracts';
import { actionPath } from './actions/action-policy.ts';
import { EVERYTHING_AVAILABLE } from './availability.ts';
import { SPARK_TOOLS, sparkToolsFor, WITHHELD_FROM_CUSTOM_AGENTS } from './server.ts';

const chat = { workspaceId: 'w', conversationId: 'c', runId: 'r' };
const names = (scope: object) =>
  sparkToolsFor(scope, EVERYTHING_AVAILABLE).map((tool) => tool.name);
const macTools = SPARK_TOOLS.filter((tool) => tool.needs === 'mac').map((tool) => tool.name);

describe('Spark tools in a custom agent’s chat', () => {
  it('names only tools that exist', () => {
    const known = new Set(SPARK_TOOLS.map((tool) => tool.name));
    expect([...WITHHELD_FROM_CUSTOM_AGENTS].filter((name) => !known.has(name))).toEqual([]);
    expect(macTools.length).toBeGreaterThan(0);
  });

  it('withholds the tools that change Spark, start chats or control the Mac', () => {
    const offered = names({ ...chat, customAgent: true });
    for (const name of [...WITHHELD_FROM_CUSTOM_AGENTS, ...macTools]) {
      expect(offered).not.toContain(name);
    }
    expect(offered).toContain('spark_push');
    expect(offered).toContain('spark_tickets');
  });

  it('still offers every one of them to a gated agent’s chat', () => {
    const offered = names(chat);
    for (const name of [...WITHHELD_FROM_CUSTOM_AGENTS, ...macTools]) {
      expect(offered).toContain(name);
    }
  });
});

describe('Spark actions in a custom agent’s chat', () => {
  const path = (provider: string, mode: string, requested = false) =>
    actionPath({ posture: sparkToolPosture(provider, mode), requested });

  it('show their card whatever mode the agent reports', () => {
    for (const mode of ['bypassPermissions', 'auto', 'agent-full-access', 'acceptEdits']) {
      expect(path('acp', mode)).toBe('confirm');
      expect(path('acp', mode, true)).toBe('confirm');
    }
  });

  it('still run at once in Auto for Claude and ask in Manual', () => {
    expect(path('claude', 'auto')).toBe('perform');
    expect(path('claude', 'default')).toBe('confirm');
  });
});
