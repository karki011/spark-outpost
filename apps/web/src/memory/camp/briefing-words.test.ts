import { describe, expect, it } from 'vitest';
import { partText, previewText } from './briefing-words.ts';

const lines = (...texts: string[]) => texts.map((text, index) => ({ id: `${index}`, text }));
const read = (...args: Parameters<typeof partText>) => {
  const { opening, sentences } = partText(...args);
  return [opening, ...sentences.map((sentence) => sentence.text)].join(' ');
};

describe('a briefing read as prose', () => {
  it('runs a first ban on from its opening and spells out the next', () => {
    expect(read('never', lines('Never push to main', 'edit legacy/'))).toBe(
      'Never push to main. Never edit legacy/.',
    );
    expect(read('never', lines('Don’t push to main'))).toBe('Never: Don’t push to main.');
  });

  it('ends each sentence once and starts the later ones with a capital', () => {
    expect(read('know', lines('prices are in cents.', 'refunds are slow'))).toBe(
      'Good to know: prices are in cents. Refunds are slow.',
    );
  });

  it('previews without code marks', () => {
    expect(previewText([{ section: 'setup', text: 'run `pnpm dev`' }])).toBe('Run pnpm dev.');
  });
});
