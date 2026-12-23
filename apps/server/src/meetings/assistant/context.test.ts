import { expect, it } from 'vitest';
import { directQuestion } from './context.ts';

const line = {
  seq: 2,
  speaker: 'others' as const,
  text: 'Where is the office?',
  startMs: 0,
  endMs: 500,
};
it('responds only to a new question from another participant', () => {
  expect(directQuestion([line], 0)?.question).toBe(line.text);
  expect(directQuestion([line], 2)).toBeNull();
  expect(directQuestion([{ ...line, speaker: 'you' }], 0)).toBeNull();
  expect(directQuestion([{ ...line, text: 'Good afternoon.' }], 0)).toBeNull();
  expect(
    directQuestion(
      [
        { ...line, text: 'When will' },
        { ...line, seq: 3, text: 'the office open' },
      ],
      0,
    )?.question,
  ).toBe('When will the office open');
});
