import { open } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import type { ProviderOutput } from '../../providers/provider.ts';
import { findPullRequests, PULL_REQUEST_URL_MAX } from '../../tasks/pr-links.ts';
import { startedTaskId } from './background-work.ts';
import { objectFields } from './object-fields.ts';
import { toolTexts } from './session-update-text.ts';
import { subagentMark } from './subagent-stream.ts';
import { opensPullRequest, pullRequestHead } from './tool-titles.ts';

export type TaskOutputReader = (file: string) => Promise<string | null>;

export interface BackgroundPullWatch {
  see(update: SessionUpdate): Promise<ProviderOutput[]>;
}

interface PullCall {
  head: string | null;
}

interface PullTask {
  call: string;
  file: string | null;
  read: boolean;
}

const OUTPUT_CHUNK_BYTES = 64 * 1024;
const OUTPUT_READ_MAX_BYTES = 64 * 1024 * 1024;
const OUTPUT_PULLS_MAX = 200;
const TASK_ID_FIELDS = ['task_id', 'bash_id', 'shell_id', 'taskId'] as const;

export async function readTaskOutputPulls(file: string): Promise<string | null> {
  const handle = await open(file, 'r').catch(() => null);
  if (!handle) return null;
  const found = new Set<string>();
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(OUTPUT_CHUNK_BYTES);
  let carry = '';
  let readBytes = 0;
  try {
    while (readBytes < OUTPUT_READ_MAX_BYTES && found.size < OUTPUT_PULLS_MAX) {
      const { bytesRead } = await handle.read(buffer, 0, OUTPUT_CHUNK_BYTES, readBytes);
      readBytes += bytesRead;
      const last = bytesRead === 0;
      const window = carry + (last ? decoder.end() : decoder.write(buffer.subarray(0, bytesRead)));
      const safeEnd = last ? window.length : window.length - PULL_REQUEST_URL_MAX;
      for (const pull of findPullRequests(window, safeEnd)) found.add(pull.url);
      if (last) break;
      carry = window.slice(-2 * PULL_REQUEST_URL_MAX);
    }
    return found.size > 0 ? [...found].join('\n') : null;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

const outputEnding = (taskId: string) => `${path.sep}tasks${path.sep}${taskId}.output`;

function outputFileOf(taskId: string, file: string): string | null {
  if (!path.isAbsolute(file) || !file.endsWith(outputEnding(taskId))) return null;
  return path.normalize(file) === file ? file : null;
}

function outputFileIn(taskId: string, texts: readonly string[]): string | null {
  const ending = outputEnding(taskId);
  for (const text of texts) {
    for (const line of text.split('\n')) {
      const at = line.indexOf(ending);
      if (at === -1) continue;
      const start = line.lastIndexOf(': ', at);
      const file = line.slice(start === -1 ? 0 : start + 2, at + ending.length).trim();
      const checked = outputFileOf(taskId, file);
      if (checked) return checked;
    }
  }
  return null;
}

function readsTask(rawInput: unknown, taskId: string): boolean {
  const input = objectFields(rawInput);
  if (TASK_ID_FIELDS.some((field) => input[field] === taskId)) return true;
  return Object.values(input).some(
    (value) => typeof value === 'string' && value.includes(outputEnding(taskId)),
  );
}

export function createBackgroundPullWatch(
  read: TaskOutputReader = readTaskOutputPulls,
): BackgroundPullWatch {
  const calls = new Map<string, PullCall>();
  const tasks = new Map<string, PullTask>();
  const readers = new Map<string, PullCall>();
  const seen = new Set<string>();

  const links = (texts: readonly string[], call: PullCall): ProviderOutput[] => {
    const found = texts
      .flatMap((text) => findPullRequests(text))
      .filter((pull) => !seen.has(pull.url));
    const unique = [...new Map(found.map((pull) => [pull.url, pull])).values()];
    for (const pull of unique) seen.add(pull.url);
    const head = unique.length === 1 ? call.head : null;
    return unique.map(({ url, title }) => ({
      kind: 'link',
      url,
      title,
      source: 'tool_output',
      ...(head ? { head } : {}),
    }));
  };

  const follow = (taskId: string, call: string, file: string | null) => {
    const known = tasks.get(taskId);
    if (known) {
      known.file ??= file;
      return;
    }
    tasks.set(taskId, { call, file, read: false });
  };

  const seeTool = (update: Extract<SessionUpdate, { toolCallId: string }>): ProviderOutput[] => {
    const id = update.toolCallId;
    const rawInput = 'rawInput' in update ? update.rawInput : undefined;
    if (opensPullRequest(update.title, rawInput)) {
      const head = pullRequestHead(rawInput) ?? calls.get(id)?.head ?? null;
      calls.set(id, { head });
    }
    const texts = toolTexts(update.content, update.rawOutput).map(([text]) => text);
    const started = startedTaskId(update as SessionUpdate);
    if (started && calls.has(id)) follow(started, id, outputFileIn(started, texts));
    for (const [taskId, task] of tasks) {
      if (task.call === id) task.file ??= outputFileIn(taskId, texts);
      if (rawInput !== undefined && readsTask(rawInput, taskId)) {
        readers.set(id, calls.get(task.call) ?? { head: null });
      }
    }
    const reader = readers.get(id);
    return reader ? links(texts, reader) : [];
  };

  const seeTask = async (
    taskId: string,
    ended: boolean,
    call: string | undefined,
    file: string | undefined,
  ): Promise<ProviderOutput[]> => {
    if (call && calls.has(call)) follow(taskId, call, null);
    const task = tasks.get(taskId);
    if (!task) return [];
    if (file) task.file ??= outputFileOf(taskId, file);
    if (!ended || task.read || !task.file) return [];
    task.read = true;
    const output = await read(task.file);
    return output ? links([output], calls.get(task.call) ?? { head: null }) : [];
  };

  return {
    async see(update) {
      if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
        return seeTool(update);
      }
      const mark = subagentMark(update);
      if (mark?.event === 'task_info') {
        return seeTask(mark.id, false, mark.info.toolCallId, mark.info.outputFile);
      }
      if (mark?.event !== 'task' || mark.turn) return [];
      return seeTask(mark.id, mark.ended, mark.info?.toolCallId, mark.info?.outputFile);
    },
  };
}
