import type { ProviderDiff, ProviderOutput } from '../providers/provider.ts';
import { NOTE_HEADING } from './member-inbox.ts';

export const LEAD_AGENT = '';
const REPEATS_TO_FLAG = 3;
const SHORTEST_CYCLE = 2;
const LONGEST_CYCLE = 4;
const HISTORY = 48;
const FILE_CHANGING_KINDS: ReadonlySet<string> = new Set(['edit', 'delete', 'move']);

export interface SeenCall {
  kind: string;
  title: string;
  target: string;
  paths: readonly string[];
  failed: boolean;
  changedFile: boolean;
}

export interface Repeat {
  shape: 'same' | 'cycle';
  length: number;
  count: number;
  kind: string;
  title: string;
}

interface Entry {
  print: string;
  call: SeenCall;
}

export interface LoopState {
  history: readonly Entry[];
}

export const NO_LOOP: LoopState = { history: [] };

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
const SLEEPS = /(^|[;&|(]\s*)sleep\s+\d/;

function changesFile(diff: ProviderDiff): boolean {
  return 'withheld' in diff || diff.oldText !== diff.newText;
}

export function seenCallOf(output: ProviderOutput): { agent: string; call: SeenCall } | null {
  if (output.kind !== 'step_finished' || output.tool !== true) return null;
  if (output.waits === true) return null;
  const kind = output.toolKind ?? 'other';
  if (kind === 'execute' && SLEEPS.test(output.target ?? output.name)) return null;
  const failed = output.failed === true;
  const diffPaths = (output.diffs ?? []).map((diff) => diff.path);
  const changedFile =
    !failed &&
    (output.diffs === undefined
      ? FILE_CHANGING_KINDS.has(kind)
      : output.diffs.some((diff) => changesFile(diff)));
  return {
    agent: output.subagent ?? LEAD_AGENT,
    call: {
      kind,
      title: tidy(output.name),
      target: tidy(output.target ?? ''),
      paths: [...(output.path ? [output.path] : []), ...diffPaths],
      failed,
      changedFile,
    },
  };
}

export function fingerprint(call: SeenCall): string {
  const paths = [...new Set(call.paths)].sort();
  const what = tidy(call.target) || tidy(call.title);
  return JSON.stringify([call.kind, what, paths, call.failed ? 'failed' : 'done']);
}

const COMMAND_INPUT = /"command":("(?:[^"\\]|\\.)*")/;

function commandOf(target: string): string | null {
  const quoted = COMMAND_INPUT.exec(target)?.[1];
  if (!quoted) return null;
  try {
    const command: unknown = JSON.parse(quoted);
    return typeof command === 'string' && command.trim() !== '' ? tidy(command) : null;
  } catch {
    return null;
  }
}

function callName(call: SeenCall): string {
  return (call.kind === 'execute' ? commandOf(call.target) : null) ?? call.title;
}

function repeatsFrom(prints: readonly string[], length: number): number {
  const tail = prints.slice(-length);
  let count = 0;
  for (let end = prints.length; end - length >= 0; end -= length) {
    const block = prints.slice(end - length, end);
    if (block.some((print, index) => print !== tail[index])) break;
    count += 1;
  }
  return count;
}

function tailCycle(history: readonly Entry[]): Repeat | null {
  const prints = history.map((entry) => entry.print);
  for (let length = SHORTEST_CYCLE; length <= LONGEST_CYCLE; length += 1) {
    if (prints.length < length * REPEATS_TO_FLAG) continue;
    const pattern = prints.slice(-length);
    if (new Set(pattern).size < length) continue;
    const count = repeatsFrom(prints, length);
    if (count < REPEATS_TO_FLAG) continue;
    const first = history[history.length - length]!.call;
    return { shape: 'cycle', length, count, kind: first.kind, title: callName(first) };
  }
  return null;
}

function sameCall(history: readonly Entry[]): Repeat | null {
  const last = history.at(-1);
  if (!last) return null;
  const count = history.filter((entry) => entry.print === last.print).length;
  if (count < REPEATS_TO_FLAG) return null;
  return { shape: 'same', length: 1, count, kind: last.call.kind, title: callName(last.call) };
}

export function seeCall(
  state: LoopState,
  call: SeenCall,
): { state: LoopState; repeat: Repeat | null; progress: boolean } {
  if (call.changedFile) return { state: NO_LOOP, repeat: null, progress: true };
  const history = [...state.history, { print: fingerprint(call), call }].slice(-HISTORY);
  const repeat = tailCycle(history) ?? sameCall(history);
  return { state: { history }, repeat, progress: false };
}

const KIND_NOUNS: Readonly<Record<string, string>> = {
  execute: 'command',
  read: 'read',
  search: 'search',
  fetch: 'fetch',
  edit: 'edit',
};

export function repeatWhat(repeat: Repeat): string {
  if (repeat.shape === 'cycle') return `same ${repeat.length} calls in a loop`;
  return `same ${KIND_NOUNS[repeat.kind] ?? 'tool call'}`;
}

export function repeatNote(repeat: Repeat, agent: string): string {
  const who = agent === LEAD_AGENT ? 'You have' : 'A sub-agent has';
  const done =
    repeat.shape === 'cycle'
      ? `repeated the same ${repeat.length} tool calls ${repeat.count} times in a row, starting with`
      : `repeated the same ${KIND_NOUNS[repeat.kind] ?? 'tool call'} ${repeat.count} times:`;
  return [
    NOTE_HEADING,
    `${who} ${done} ${repeat.title.slice(0, 160)}, with no file changed in between.`,
    'Change your approach, or say why repeating it is needed.',
  ].join('\n');
}
