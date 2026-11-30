import { describe, expect, it } from 'vitest';
import { parsePolish, polishFence, polishPrompt } from './polish-prompt.ts';

const F = 'a1b2c3';

function reply(prompt: string, questions: string): string {
  return `<prompt-${F}>${prompt}</prompt-${F}><questions-${F}>${questions}</questions-${F}>`;
}

describe('polishPrompt', () => {
  it('wraps the draft, names the agent and asks for the fenced tags', () => {
    const prompt = polishPrompt({ draft: 'fix @login', agent: 'Claude', fence: F });
    expect(prompt).toContain('<draft>\nfix @login\n</draft>');
    expect(prompt).toContain('Agent: Claude');
    expect(prompt).toContain(`<prompt-${F}>`);
    expect(prompt).toContain(`</questions-${F}>`);
  });

  it('picks a fence the draft does not hold', () => {
    const fence = polishFence('anything');
    expect(fence).toMatch(/^[0-9a-f]{12}$/);
    expect(polishFence('x')).not.toBe(fence);
  });
});

describe('parsePolish', () => {
  it('reads the rewrite and one question per line', () => {
    const text = `Sure.\n${reply('\nRenew the token.\n\nDone when\n- it works\n', '\n- Google or Microsoft?\n* Which test?\n')}`;
    expect(parsePolish(text, F)).toEqual({
      text: 'Renew the token.\n\nDone when\n- it works',
      questions: ['Google or Microsoft?', 'Which test?'],
    });
  });

  it('keeps plain prompt and questions tags quoted in the rewrite and the questions', () => {
    const text = reply(
      'Keep "</prompt>", "<questions>" and "</questions>" as written.',
      '\n- Should "</prompt>" also be escaped?\n',
    );
    expect(parsePolish(text, F)).toEqual({
      text: 'Keep "</prompt>", "<questions>" and "</questions>" as written.',
      questions: ['Should "</prompt>" also be escaped?'],
    });
  });

  it('refuses a reply that has questions but no rewrite', () => {
    expect(() => parsePolish(`<questions-${F}>- Which file?</questions-${F}>`, F)).toThrow(
      'without a rewritten draft',
    );
  });

  it('refuses an unclosed or empty rewrite', () => {
    expect(() => parsePolish(`<prompt-${F}>rewrite`, F)).toThrow('without a rewritten draft');
    expect(() => parsePolish(reply('  ', ''), F)).toThrow('without a rewritten draft');
  });

  it('gives no questions for an empty block', () => {
    expect(parsePolish(reply('ok', '\n'), F).questions).toEqual([]);
  });

  it('uses the whole reply when the agent ignored the format', () => {
    expect(parsePolish('  Just the text \n', F)).toEqual({ text: 'Just the text', questions: [] });
  });
});
