import { describe, expect, it } from 'vitest';
import type { ProviderTurn } from '../../providers/provider.ts';
import { commandFirstBlocks } from './conversation-prompt.ts';
import { CHANGED_INSTRUCTIONS_HEADING, carriesChangedInstructions } from './session-prompt.ts';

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
