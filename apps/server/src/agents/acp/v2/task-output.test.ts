import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { readTaskOutput } from '../../../background-tasks/output-reader.ts';
import { TASK_TAIL_CHARS, createTaskOutputs } from './task-output.ts';

const parent = mkdtempSync(path.join(tmpdir(), 'spark-task-output-test-'));

afterEach(() => rmSync(parent, { recursive: true, force: true }));

it('keeps a capped tail of a command in a file the output reader accepts, and removes it', async () => {
  const outputs = createTaskOutputs(parent);
  outputs.write('task_1', 'early\n', false);
  const file = outputs.pathOf('task_1')!;
  expect(outputs.pathOf('../escape')).toBeNull();
  outputs.write('task_1', 'late\n', false);
  await outputs.settled();
  expect(readFileSync(file, 'utf8')).toBe('early\nlate\n');
  expect((await readTaskOutput(file, 'task_1', []))?.lines).toEqual(['early', 'late']);
  outputs.write('task_1', 'x'.repeat(TASK_TAIL_CHARS + 10), true);
  await outputs.settled();
  expect(readFileSync(file, 'utf8')).toHaveLength(TASK_TAIL_CHARS);
  outputs.close();
  expect(existsSync(file)).toBe(false);
  expect(outputs.pathOf('task_2')).toBeNull();
});
