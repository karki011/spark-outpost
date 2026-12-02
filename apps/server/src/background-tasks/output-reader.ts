import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename, dirname, isAbsolute, normalize } from 'node:path';
import {
  BACKGROUND_TAIL_LINES,
  outputSummary,
  plainOutputLines,
  type BackgroundOutput,
} from '@spark-outpost/contracts';
import { redactSecrets } from '../audit/redact-stream.ts';
import { storableText } from '../audit/redact.ts';

export const TAIL_BYTES = 8 * 1024;
const LINE_CHARS = 400;
const SAFE_TASK_ID = /^[A-Za-z0-9_-]{1,200}$/;

export function outputPathAllowed(path: string, taskId: string): boolean {
  if (!SAFE_TASK_ID.test(taskId)) return false;
  if (!isAbsolute(path) || normalize(path) !== path) return false;
  return basename(path) === `${taskId}.output` && basename(dirname(path)) === 'tasks';
}

export function tailLines(text: string, cut: boolean, secretValues: readonly string[]): string[] {
  const firstBreak = text.indexOf('\n');
  if (cut && firstBreak < 0) return [];
  const whole = cut ? text.slice(firstBreak + 1) : text;
  const plain = plainOutputLines(whole).join('\n');
  const lines = storableText(redactSecrets(plain, secretValues)).split('\n');
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  return lines.map((line) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line));
}

export async function readTaskOutput(
  path: string,
  taskId: string,
  secretValues: readonly string[],
  now: number = Date.now(),
): Promise<BackgroundOutput | null> {
  if (!outputPathAllowed(path, taskId)) return null;
  const link = await lstat(path).catch(() => null);
  if (!link?.isFile()) return null;
  const noFollow = (constants as { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0;
  const handle = await open(path, constants.O_RDONLY | noFollow).catch(() => null);
  if (!handle) return null;
  try {
    const info = await handle.stat();
    if (!info.isFile()) return null;
    const start = Math.max(0, info.size - TAIL_BYTES);
    const buffer = Buffer.alloc(info.size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const lines = tailLines(
      buffer.subarray(0, bytesRead).toString('utf8'),
      start > 0,
      secretValues,
    );
    return {
      lines: lines.slice(-BACKGROUND_TAIL_LINES),
      bytes: info.size,
      quietMs: Math.max(0, Math.round(now - info.mtimeMs)),
      summary: outputSummary(lines),
    };
  } finally {
    await handle.close();
  }
}
