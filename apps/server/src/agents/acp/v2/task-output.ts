import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface TaskOutputs {
  pathOf(taskId: string): string | null;
  write(taskId: string, text: string, replace: boolean): void;
  ended(taskId: string): void;
  settled(): Promise<void>;
  close(): void;
}

export const TASK_TAIL_CHARS = 64 * 1024;
const SAFE_TASK_ID = /^[A-Za-z0-9_-]{1,200}$/;

export function createTaskOutputs(parent: string = tmpdir()): TaskOutputs {
  const tails = new Map<string, string>();
  const files = new Map<string, string>();
  let root: string | null = null;
  let writing: Promise<void> = Promise.resolve();
  let closed = false;

  const save = (taskId: string) => {
    const file = files.get(taskId);
    if (!file) return;
    const text = tails.get(taskId) ?? '';
    writing = writing
      .then(() => (closed ? undefined : writeFile(file, text)))
      .catch(() => undefined);
  };

  return {
    pathOf(taskId) {
      if (closed || !SAFE_TASK_ID.test(taskId)) return null;
      const known = files.get(taskId);
      if (known) return known;
      try {
        root ??= mkdtempSync(path.join(parent, 'spark-v2-tasks-'));
        mkdirSync(path.join(root, 'tasks'), { recursive: true });
      } catch {
        return null;
      }
      const file = path.join(root, 'tasks', `${taskId}.output`);
      files.set(taskId, file);
      save(taskId);
      return file;
    },
    write(taskId, text, replace) {
      if (closed) return;
      const next = (replace ? '' : (tails.get(taskId) ?? '')) + text;
      tails.set(taskId, next.length > TASK_TAIL_CHARS ? next.slice(-TASK_TAIL_CHARS) : next);
      save(taskId);
    },
    ended(taskId) {
      tails.delete(taskId);
    },
    settled: () => writing,
    close() {
      closed = true;
      tails.clear();
      files.clear();
      if (root) rmSync(root, { recursive: true, force: true });
      root = null;
    },
  };
}
