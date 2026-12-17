import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface TaskOutputs {
  pathOf(taskId: string): string | null;
  write(taskId: string, text: string, replace: boolean): void;
  finished(taskId: string): void;
  ended(taskId: string): void;
  settled(): Promise<void>;
  close(): void;
}

export const TASK_TAIL_CHARS = 64 * 1024;
const PARKED_TAILS = 16;
const SAFE_TASK_ID = /^[A-Za-z0-9_-]{1,200}$/;

export function createTaskOutputs(parent: string = tmpdir()): TaskOutputs {
  const tails = new Map<string, string>();
  const files = new Map<string, string>();
  let root: string | null = null;
  let writing: Promise<void> = Promise.resolve();
  let closed = false;

  const dirty = new Set<string>();
  const parked: string[] = [];
  let flushing = false;

  const flush = async () => {
    for (const taskId of dirty) {
      dirty.delete(taskId);
      const file = files.get(taskId);
      if (file && !closed) await writeFile(file, tails.get(taskId) ?? '').catch(() => undefined);
    }
    flushing = false;
  };

  const save = (taskId: string) => {
    if (!files.has(taskId)) return;
    dirty.add(taskId);
    if (flushing) return;
    flushing = true;
    writing = writing.then(flush);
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
    finished(taskId) {
      if (files.has(taskId) || !tails.has(taskId) || parked.includes(taskId)) return;
      parked.push(taskId);
      while (parked.length > PARKED_TAILS) {
        const oldest = parked.shift();
        if (oldest !== undefined && !files.has(oldest)) tails.delete(oldest);
      }
    },
    ended(taskId) {
      writing = writing.then(() => {
        tails.delete(taskId);
      });
    },
    settled: () => writing,
    close() {
      closed = true;
      tails.clear();
      files.clear();
      dirty.clear();
      if (root) rmSync(root, { recursive: true, force: true });
      root = null;
    },
  };
}
