import { expect, it } from 'vitest';
import { z } from 'zod';
import { taskWithDoneCheck, threadsTool } from './threads-tool.ts';

it('adds the done check and the proof to the end of the task', () => {
  expect(
    taskWithDoneCheck('Add the endpoint.', {
      doneWhen: 'GET /orders returns 200.',
      proof: 'Test output.',
    }),
  ).toBe('Add the endpoint.\n\nDone when: GET /orders returns 200.\nProof: Test output.');
});

it('requires a done check and a proof for every piece', () => {
  const input = z.object(threadsTool.input);
  const piece = { title: 'Orders API', task: 'Add the endpoint.' };
  expect(input.safeParse({ pieces: [piece] }).success).toBe(false);
  expect(
    input.safeParse({ pieces: [{ ...piece, doneWhen: 'Tests pass.', proof: 'Output.' }] }).success,
  ).toBe(true);
});
