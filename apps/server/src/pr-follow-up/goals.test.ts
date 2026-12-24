import { describe, expect, it } from 'vitest';
import { scoreLabel } from '@spark-outpost/contracts';
import { scoreOf, headScore } from './goals.ts';

describe('score evidence', () => {
  it('accepts a headed score, ignoring quoted, commented and unrelated fractions', () => {
    expect(scoreOf('### **Confidence Score:** 5/5')).toBe(5);
    expect(scoreOf('> Score: 5/5\n<!-- Score: 5/5 -->\n5/5 checks passed')).toBeNull();
    expect(scoreOf('```\nScore: 5/5\n```\nScore: 4/5.')).toBe(4);
    expect(scoreOf('Example:\n\n    Score: 5/5\n\nScore: 4/5')).toBe(4);
    expect(scoreOf('\tScore: 5/5')).toBeNull();
    expect(scoreOf('````\n```\nScore: 5/5\n````\nScore: 4/5')).toBe(4);
    expect(scoreOf('~~~~js\n~~~\nScore: 5/5\n~~~~~\nScore: 3/5')).toBe(3);
    expect(scoreOf('Score: 5/50')).toBeNull();
    expect(scoreLabel({ actual: 5, minimum: 5, bot: 'judge' })).toBe('judge 5/5 · goal met');
  });
  it('never revives a previous review when the latest lacks a usable score', () => {
    const review = {
      state: 'COMMENTED',
      body: 'Score: 5/5',
      user: { login: 'Bot' },
      commit_id: 'new',
    };
    expect(headScore('bot', [review, { ...review, state: 'DISMISSED' }], 'new')).toBeNull();
    expect(headScore('bot', [review, { ...review, body: '' }], 'new')).toBeNull();
    expect(headScore('bot', [review], 'old')).toBeNull();
  });
});
