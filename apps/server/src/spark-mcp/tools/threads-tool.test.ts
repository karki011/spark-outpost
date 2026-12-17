import { expect, it } from 'vitest';
import { z } from 'zod';
import { taskWithDoneCheck, threadsTool, withDoneChecks } from './threads-tool.ts';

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

it('refuses a task with no room for the check lines instead of clipping them', () => {
  const checks = { doneWhen: 'Tests pass.', proof: 'Output.' };
  const piece = { title: 'Orders API', startsAfter: [], ...checks };
  expect(() => withDoneChecks([{ ...piece, task: 'x'.repeat(20_000) }])).toThrow(
    'Shorten the task to 19961 characters or fewer',
  );
  const [fits] = withDoneChecks([{ ...piece, task: 'x'.repeat(19_961) }]);
  expect(fits?.task).toHaveLength(20_000);
  expect(fits?.task.endsWith('Proof: Output.')).toBe(true);
});
