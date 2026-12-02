import { mkdtemp, mkdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TAIL_BYTES, outputPathAllowed, readTaskOutput } from './output-reader.ts';

let root: string;
let tasks: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'spark-task-output-'));
  tasks = join(root, 'tasks');
  await mkdir(tasks);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('background task output', () => {
  it('accepts only the adapter path shape for that task', () => {
    expect(outputPathAllowed('/tmp/x/tasks/b7x.output', 'b7x')).toBe(true);
    expect(outputPathAllowed('/tmp/x/tasks/other.output', 'b7x')).toBe(false);
    expect(outputPathAllowed('/tmp/x/logs/b7x.output', 'b7x')).toBe(false);
    expect(outputPathAllowed('tasks/b7x.output', 'b7x')).toBe(false);
    expect(outputPathAllowed('/tmp/x/../tasks/b7x.output', 'b7x')).toBe(false);
    expect(outputPathAllowed('/tmp/x/tasks/../b7x.output', '../b7x')).toBe(false);
  });

  it('reads only the last bytes and drops the cut first line', async () => {
    const path = join(tasks, 'b7x.output');
    const early = `first line ${'x'.repeat(TAIL_BYTES)}\n`;
    const late = Array.from({ length: 8 }, (_, index) => `line ${index + 1}`).join('\n');
    await writeFile(path, `${early}${late}\n`);
    const output = await readTaskOutput(path, 'b7x', []);
    expect(output?.lines).toEqual(['line 4', 'line 5', 'line 6', 'line 7', 'line 8']);
    expect(output?.bytes).toBe(Buffer.byteLength(`${early}${late}\n`));
    expect(output?.summary?.text).toBe('line 8');
  });

  it('strips colour codes, keeps the last carriage-return frame and redacts secrets', async () => {
    const path = join(tasks, 'b7x.output');
    await writeFile(
      path,
      '\u001b[32mok\u001b[0m\nprogress 1/3\rprogress 2/3\ntoken s3cr3t-value-1234 used\n',
    );
    const output = await readTaskOutput(path, 'b7x', ['s3cr3t-value-1234']);
    expect(output?.lines[0]).toBe('ok');
    expect(output?.lines[1]).toBe('progress 2/3');
    expect(output?.lines.join('\n')).not.toContain('s3cr3t-value-1234');
  });

  it('redacts a secret that colour codes split apart', async () => {
    const path = join(tasks, 'b7x.output');
    await writeFile(path, 'token orchid-\u001b[32mlantern-7392\u001b[0m used\n');
    const output = await readTaskOutput(path, 'b7x', ['orchid-lantern-7392']);
    expect(output?.lines.join('\n')).not.toContain('orchid-lantern-7392');
    expect(output?.summary?.text ?? '').not.toContain('lantern-7392');
  });

  it('shows nothing when the tail it read holds no whole line', async () => {
    const path = join(tasks, 'b7x.output');
    await writeFile(path, `start\n${'y'.repeat(TAIL_BYTES + 10)}`);
    const output = await readTaskOutput(path, 'b7x', []);
    expect(output?.lines).toEqual([]);
  });

  it('reports how long the file has been quiet', async () => {
    const path = join(tasks, 'b7x.output');
    await writeFile(path, 'hello\n');
    const changed = new Date(Date.now() - 60_000);
    await utimes(path, changed, changed);
    const output = await readTaskOutput(path, 'b7x', [], changed.getTime() + 60_000);
    expect(output?.quietMs).toBe(60_000);
  });

  it('refuses a symlink, a missing file and a path for another task', async () => {
    const target = join(root, 'secret.txt');
    await writeFile(target, 'not task output');
    const link = join(tasks, 'b7x.output');
    await symlink(target, link);
    expect(await readTaskOutput(link, 'b7x', [])).toBeNull();
    expect(await readTaskOutput(join(tasks, 'gone.output'), 'gone', [])).toBeNull();
    await writeFile(join(tasks, 'c9.output'), 'x');
    expect(await readTaskOutput(join(tasks, 'c9.output'), 'b7x', [])).toBeNull();
  });
});
