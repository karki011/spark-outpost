import { describe, expect, it } from 'vitest';
import { parsePolish, polishPrompt } from './polish-prompt.ts';

describe('polishPrompt', () => {
  it('wraps the draft and names the agent', () => {
    const prompt = polishPrompt({ draft: 'fix @login', agent: 'Claude' });
    expect(prompt).toContain('<draft>\nfix @login\n</draft>');
    expect(prompt).toContain('Agent: Claude');
  });
});

describe('parsePolish', () => {
  it('reads the rewrite and one question per line', () => {
    const reply =
      'Sure.\n<prompt>\nRenew the token.\n\nDone when\n- it works\n</prompt>\n<questions>\n- Google or Microsoft?\n* Which test?\n</questions>';
    expect(parsePolish(reply)).toEqual({
      text: 'Renew the token.\n\nDone when\n- it works',
      questions: ['Google or Microsoft?', 'Which test?'],
    });
  });

  it('keeps a literal closing tag the draft quoted', () => {
    const reply = '<prompt>Keep "</prompt>" unchanged.</prompt><questions>\n- Why?\n</questions>';
    expect(parsePolish(reply)).toEqual({
      text: 'Keep "</prompt>" unchanged.',
      questions: ['Why?'],
    });
  });

  it('keeps literal questions tags the draft quoted inside the prompt', () => {
    const reply =
      '<prompt>Keep "<questions>" and "</questions>" unchanged.</prompt><questions>\n- Why?\n</questions>';
    expect(parsePolish(reply)).toEqual({
      text: 'Keep "<questions>" and "</questions>" unchanged.',
      questions: ['Why?'],
    });
  });

  it('gives no questions when only the prompt quotes a questions tag', () => {
    expect(parsePolish('<prompt>Keep "<questions>" as is.</prompt>')).toEqual({
      text: 'Keep "<questions>" as is.',
      questions: [],
    });
  });

  it('gives no questions for an empty block', () => {
    expect(parsePolish('<prompt>ok</prompt><questions>\n</questions>').questions).toEqual([]);
  });

  it('uses the whole reply when the agent ignored the format', () => {
    expect(parsePolish('  Just the text \n')).toEqual({ text: 'Just the text', questions: [] });
  });
});
