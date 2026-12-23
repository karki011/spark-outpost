import { expect, it } from 'vitest';
import { meetingBlocks } from './runner.ts';

it('keeps text and supported images when a model cannot read a meeting PDF', () => {
  const input = {
    prompt: 'What changed?',
    files: [
      {
        kind: 'file' as const,
        mediaType: 'application/pdf',
        name: 'brief.pdf',
        data: Buffer.from('private'),
      },
      {
        kind: 'image' as const,
        mediaType: 'image/png',
        name: 'slide.png',
        data: Buffer.from('pixels'),
      },
    ],
  };
  const blocks = meetingBlocks(input, { image: true, embeddedContext: false });
  expect(blocks.map((block) => block.type)).toEqual(['text', 'text', 'image']);
  expect(blocks[0]).toMatchObject({ text: input.prompt });
  expect(blocks[1]).toMatchObject({ text: expect.stringContaining('brief.pdf') });
  expect(
    meetingBlocks(input, { image: false, embeddedContext: false }).every(
      (block) => block.type === 'text',
    ),
  ).toBe(true);
});
