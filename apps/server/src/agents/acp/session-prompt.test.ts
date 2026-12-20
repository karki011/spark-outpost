import type * as acp from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProviderTurn } from '../../providers/provider.ts';
import { withClaudeSpark } from './spark-instructions.ts';
import { commandFirstBlocks } from './conversation-prompt.ts';
import {
  CHANGED_INSTRUCTIONS_HEADING,
  carriesChangedInstructions,
  sessionPromptHash,
  sessionPromptText,
  withChangedInstructions,
} from './session-prompt.ts';

const turn = (turnPreamble: string | undefined) => ({ turnPreamble }) as unknown as ProviderTurn;

describe('a resumed command turn that carries changed instructions', () => {
  it('is told apart from one with nothing new to tell', () => {
    expect(carriesChangedInstructions(turn(`${CHANGED_INSTRUCTIONS_HEADING}\n\nOver.`))).toBe(true);
    expect(carriesChangedInstructions(turn(undefined))).toBe(false);
    expect(carriesChangedInstructions(turn('A task from another chat.'))).toBe(false);
  });

  it('sends the instructions first and the command as the last text block, so it still runs', () => {
    const told = `${CHANGED_INSTRUCTIONS_HEADING}\n\nEnd every reply: Over.`;
    const blocks = commandFirstBlocks([], told, '/review src');

    expect(blocks.at(-1)).toEqual({ type: 'text', text: '/review src' });
    const before = blocks.slice(0, -1).map((block) => (block.type === 'text' ? block.text : ''));
    expect(before.join('\n')).toContain('End every reply: Over.');
  });
});

describe('a resumed session told other instructions than it started with', () => {
  const request = {
    cwd: '/work',
    mcpServers: [],
    _meta: { systemPrompt: { append: 'End every reply: Over.' } },
  } as unknown as acp.NewSessionRequest;
  const resumed = (skipsInstructionsNote?: boolean) =>
    ({
      prompt: '/compact',
      session: {
        workdir: null,
        resume: { sessionId: 's', cwd: '/work', additionalDirectories: [], promptHash: 'old' },
        freshReason: null,
        ...(skipsInstructionsNote ? { skipsInstructionsNote } : {}),
      },
    }) as unknown as ProviderTurn;

  it('refreshes PR check options once when Claude resumes with the scheduling tool', () => {
    const prompt = (prChecks: boolean) =>
      withClaudeSpark(null, { displayName: 'Sam', personality: 'friendly' }, true, {
        name: 'spark',
        browser: false,
        prChecks,
      })?.appendPrompt ?? '';
    const prior = prompt(false);
    expect(prior).not.toContain('schedule.until');
    const current = prompt(true);
    const turn = resumed();
    const resume = turn.session!.resume!;
    resume.promptHash = sessionPromptHash(prior)!;
    expect(withChangedInstructions(turn, current, true, true).turnPreamble).toContain(
      'schedule.until',
    );
    resume.promptHash = sessionPromptHash(current)!;
    expect(withChangedInstructions(turn, current, true, true).turnPreamble).toBeUndefined();
  });

  it('gets the note on an ordinary turn', () => {
    expect(
      carriesChangedInstructions(
        withChangedInstructions(resumed(), sessionPromptText(request), true, true),
      ),
    ).toBe(true);
  });

  it('gets no note on a turn that will not record the new instructions, such as Spark compacting', () => {
    const told = withChangedInstructions(resumed(true), sessionPromptText(request), true, true);
    expect(carriesChangedInstructions(told)).toBe(false);
  });

  it('gets the note from instructions that never travel in the session request, as Codex’s do', () => {
    const told = withChangedInstructions(resumed(), 'You are Juniper.', true, true);
    expect(told.turnPreamble).toBe(`${CHANGED_INSTRUCTIONS_HEADING}\n\nYou are Juniper.`);
  });

  it('gets no note when there are no instructions to tell', () => {
    expect(carriesChangedInstructions(withChangedInstructions(resumed(), '', true, true))).toBe(
      false,
    );
  });
});
