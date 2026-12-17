import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readTaskOutput } from '../../../background-tasks/output-reader.ts';
import { TASK_TAIL_CHARS, createTaskOutputs } from './task-output.ts';

let parent = '';

beforeEach(() => {
  parent = mkdtempSync(path.join(tmpdir(), 'spark-task-output-test-'));
});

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

it('keeps output from before the command moved to the background, until the task ends', async () => {
  const outputs = createTaskOutputs(parent);
  outputs.write('task_1', 'early\n', false);
  outputs.finished('task_1');
  const file = outputs.pathOf('task_1')!;
  outputs.write('task_1', 'late\n', false);
  await outputs.settled();
  expect(readFileSync(file, 'utf8')).toBe('early\nlate\n');
  outputs.close();
});

it('writes the newest tail once a burst of output settles and drops old finished commands', async () => {
  const outputs = createTaskOutputs(parent);
  const file = outputs.pathOf('task_1')!;
  for (let line = 0; line < 200; line += 1) outputs.write('task_1', `${line}\n`, false);
  await outputs.settled();
  expect(readFileSync(file, 'utf8').endsWith('198\n199\n')).toBe(true);
  outputs.write('old', 'gone\n', false);
  outputs.finished('old');
  for (let index = 0; index < 20; index += 1) {
    outputs.write(`done_${index}`, 'x', false);
    outputs.finished(`done_${index}`);
  }
  const late = outputs.pathOf('old')!;
  await outputs.settled();
  expect(readFileSync(late, 'utf8')).toBe('');
  outputs.close();
});

it('writes a command’s last output even when the task ends before the write runs', async () => {
  const outputs = createTaskOutputs(parent);
  const file = outputs.pathOf('task_1')!;
  outputs.write('task_1', 'last line\n', false);
  outputs.ended('task_1');
  await outputs.settled();
  expect(readFileSync(file, 'utf8')).toBe('last line\n');
  outputs.close();
});
