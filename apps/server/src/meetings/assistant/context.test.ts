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

it('keeps a question across a short interruption but never repeats an earlier one', () => {
  for (const speaker of ['you', 'others'] as const) {
    const lines = [line, { ...line, seq: 3, speaker, text: 'One moment.' }];
    expect(directQuestion(lines, 1)?.question).toBe(line.text);
    expect(directQuestion(lines, 2)).toBeNull();
  }
});

it('stops at the user’s answer even for a short confirmation, and accepts a later question', () => {
  for (const text of ['Five thousand, approved.', 'Yes.', 'Monday.']) {
    const answered = [line, { ...line, seq: 3, speaker: 'you' as const, text }];
    expect(directQuestion(answered, 0)).toBeNull();
    expect(directQuestion([...answered, { ...line, seq: 4, text: 'Who owns it?' }], 0)?.seq).toBe(
      4,
    );
  }
});

it('detects an unpunctuated question after an unfinished remark', () => {
  expect(
    directQuestion(
      [
        { ...line, text: 'The new plan' },
        { ...line, seq: 3, text: 'When is launch' },
      ],
      0,
    )?.question,
  ).toBe('When is launch');
});
