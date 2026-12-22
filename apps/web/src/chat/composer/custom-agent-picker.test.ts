import { describe, expect, it } from 'vitest';
import { customAgentReady } from '@spark-outpost/contracts';
import {
  agentCapabilities,
  choiceKey,
  customAgentName,
  pickerAgents,
} from './custom-agent-picker.ts';
import {
  GEMINI,
  GEMINI_ID,
  OPENCODE_ID,
  OPENCODE_SIGNED_OUT,
  UNTESTED,
} from './custom-agent-fixtures.ts';

const GATED = [
  { id: 'claude', name: 'Claude' },
  { id: 'codex', name: 'Codex' },
] as const;

describe('custom agents in the agent picker', () => {
  it('treats only a tested, signed-in agent as ready', () => {
    expect(customAgentReady(GEMINI)).toBe(true);
    expect(customAgentReady(OPENCODE_SIGNED_OUT)).toBe(false);
    expect(customAgentReady(UNTESTED)).toBe(false);
  });

  it('lists ready agents after Claude and Codex', () => {
    const agents = [GEMINI, OPENCODE_SIGNED_OUT, UNTESTED];
    const listed = pickerAgents(GATED, agents, { provider: 'claude' });
    expect(listed.map((entry) => entry.name)).toEqual(['Claude', 'Codex', 'Gemini']);
    expect(listed[2]).toEqual({ id: 'acp', name: 'Gemini', acpAgentId: GEMINI_ID, icon: null });
  });

  it('keeps the chat’s own agent listed while it needs sign-in', () => {
    const agents = [GEMINI, OPENCODE_SIGNED_OUT];
    const listed = pickerAgents(GATED, agents, { provider: 'acp', acpAgentId: OPENCODE_ID });
    expect(listed.map((entry) => entry.name)).toEqual(['Claude', 'Codex', 'Gemini', 'OpenCode']);
  });

  it('builds the columns from the agent’s own probe', () => {
    const capabilities = agentCapabilities(GEMINI);
    expect(capabilities?.models.map((model) => model.label)).toEqual([
      'Gemini Pro',
      'Gemini Flash',
    ]);
    expect(capabilities?.modes.map((mode) => mode.label)).toEqual(['Ask first', 'YOLO']);
    expect(capabilities?.efforts).toEqual([]);
    expect(capabilities?.defaultModel).toBe('gemini-pro');
    expect(capabilities?.defaultMode).toBe('default');
    expect(agentCapabilities(UNTESTED)).toBeUndefined();
  });

  it('prefers the defaults saved for new chats over the probe’s current values', () => {
    const chosen = { ...GEMINI, defaults: { model: 'gemini-flash', mode: 'yolo', effort: null } };
    expect(agentCapabilities(chosen)?.defaultModel).toBe('gemini-flash');
    expect(agentCapabilities(chosen)?.defaultMode).toBe('yolo');
  });

  it('tells two custom agents apart', () => {
    expect(choiceKey({ provider: 'acp', acpAgentId: GEMINI_ID })).not.toBe(
      choiceKey({ provider: 'acp', acpAgentId: OPENCODE_ID }),
    );
    expect(choiceKey({ provider: 'claude', acpAgentId: GEMINI_ID })).toBe('claude');
    expect(choiceKey({ provider: null })).toBeNull();
  });

  it('names an agent it can no longer find as a custom agent', () => {
    expect(customAgentName(undefined)).toBe('Custom agent');
    expect(customAgentName(GEMINI)).toBe('Gemini');
  });
});
