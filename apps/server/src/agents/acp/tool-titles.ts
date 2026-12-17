import type * as acp from '@agentclientprotocol/sdk/unstable';
import { friendlyStep, isMcpToolName, type StepEnd } from '@spark-outpost/contracts';
import { hostingCommands } from '../../approvals/git-commands.ts';
import {
  API_FIELD_FLAGS,
  apiEndpoint,
  apiMethod,
  apiWords,
  flagValues,
} from '../../approvals/gh-reads.ts';
import { objectFields } from './object-fields.ts';

export function toolNameOf(toolCall: Pick<acp.ToolCallUpdate, '_meta' | 'title'>): string | null {
  const named = objectFields(toolCall).name;
  if (typeof named === 'string' && named.trim()) return named.trim();
  const meta = objectFields(objectFields(toolCall._meta).claudeCode).toolName;
  if (typeof meta === 'string' && meta.trim()) return meta.trim();
  return toolCall.title && isMcpToolName(toolCall.title) ? toolCall.title.trim() : null;
}

const ABSOLUTE_PATH = /(^|[\s(])(\/[^\s`'")]+)/g;

function asCommand(title: string, kind: string | null | undefined): string {
  const runs = kind === 'execute' && title !== 'Terminal' && !title.includes('`');
  return runs ? `\`${title}\`` : title;
}

export function describeTool(title: string, kind?: string | null, input?: unknown): string {
  const trimmed = title.trim();
  if (!trimmed) return 'Using a tool';
  if (trimmed === 'spark: spark_pr') return 'Checking pull request';
  const friendly = friendlyStep(trimmed, input);
  if (friendly !== trimmed) return friendly;
  return asCommand(trimmed, kind)
    .split('`')
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(ABSOLUTE_PATH, (_match, lead: string, path: string) => {
            const name = path.split('/').filter(Boolean).at(-1) ?? path;
            return `${lead}\`${name}\``;
          }),
    )
    .join('`');
}

const UNADDRESSED_FETCH = 'Fetch';

export function awaitsAddress(title: string, kind: string | null | undefined): boolean {
  return kind === 'fetch' && title.trim() === UNADDRESSED_FETCH;
}

const TARGET_CHARS = 400;

const OPENS_PULL_REQUEST =
  /\bgh\s+pr\s+create\b|\bhub\s+pull-request\b|\bglab\s+mr\s+create\b|create_pull_request/i;
const PULLS_ENDPOINT = /^\/?repos\/[^/\s]+\/[^/\s]+\/pulls\/?$/i;
const HEAD_FIELD = /^head=(.+)$/;

function pullCreatingApiCalls(rawInput: unknown): string[][] {
  const { command } = objectFields(rawInput);
  if (typeof command !== 'string') return [];
  return hostingCommands(command)
    .filter((words) => words[0] === 'gh' && words[1] === 'api')
    .map((words) => apiWords(words.slice(2)))
    .filter((args) => {
      const endpoint = apiEndpoint(args);
      if (endpoint === 'graphql') return /\bcreatePullRequest\b/.test(args.join(' '));
      return endpoint !== null && PULLS_ENDPOINT.test(endpoint) && apiMethod(args) === 'POST';
    });
}

export function opensPullRequest(title: string | null | undefined, rawInput: unknown): boolean {
  if (title && OPENS_PULL_REQUEST.test(title)) return true;
  if (rawInput === undefined || rawInput === null) return false;
  if (pullCreatingApiCalls(rawInput).length > 0) return true;
  try {
    return OPENS_PULL_REQUEST.test(JSON.stringify(rawInput) ?? '');
  } catch {
    return false;
  }
}

const PR_CREATE_VALUE_FLAGS: ReadonlySet<string> = new Set([
  '-a',
  '--assignee',
  '-B',
  '--base',
  '-b',
  '--body',
  '-F',
  '--body-file',
  '-l',
  '--label',
  '-m',
  '--milestone',
  '-p',
  '--project',
  '-r',
  '--reviewer',
  '-R',
  '--repo',
  '-T',
  '--template',
  '-t',
  '--title',
]);

function headFlagValue(args: readonly string[]): string | null {
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]!;
    if (token === '--head' || token === '-H') return args[index + 1] ?? null;
    if (token.startsWith('--head=')) return token.slice('--head='.length);
    if (/^-H[^-]/.test(token)) return token.slice(2).replace(/^=/, '');
    if (PR_CREATE_VALUE_FLAGS.has(token)) index += 1;
  }
  return null;
}

function apiHead(args: readonly string[]): string | null {
  const heads = flagValues(args, API_FIELD_FLAGS).flatMap((field) => {
    const head = HEAD_FIELD.exec(field)?.[1];
    return head ? [head] : [];
  });
  return heads.length === 1 ? heads[0]! : null;
}

export function pullRequestHead(rawInput: unknown): string | null {
  const { command } = objectFields(rawInput);
  if (typeof command !== 'string') return null;
  const creates = hostingCommands(command).filter(
    (words) => words[0] === 'gh' && words[1] === 'pr' && words[2] === 'create',
  );
  const viaApi = pullCreatingApiCalls(rawInput);
  if (creates.length + viaApi.length !== 1) return null;
  const head = creates[0] ? headFlagValue(creates[0].slice(3)) : apiHead(viaApi[0]!);
  if (!head) return null;
  return head.slice(head.indexOf(':') + 1) || null;
}

function isEmptyInput(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && value !== null && Object.keys(value).length === 0;
}

export function toolTarget(
  locations: readonly { path: string; line?: number | null }[] | null | undefined,
  rawInput: unknown,
): string | null {
  const paths = (locations ?? []).map((location) => `${location.path}:${location.line ?? ''}`);
  let input = '';
  if (rawInput !== undefined && rawInput !== null && !isEmptyInput(rawInput)) {
    try {
      input = JSON.stringify(rawInput) ?? '';
    } catch {
      input = '';
    }
  }
  const target = [paths.join(','), input].filter(Boolean).join(' ');
  return target ? target.slice(0, TARGET_CHARS) : null;
}

const PATH_KEYS = ['file_path', 'notebook_path', 'path'];

export function toolPath(
  locations: readonly { path: string }[] | null | undefined,
  rawInput: unknown,
): string | null {
  const located = locations?.find((location) => location.path)?.path;
  if (located) return located;
  if (typeof rawInput !== 'object' || rawInput === null) return null;
  const input = rawInput as Record<string, unknown>;
  for (const key of PATH_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

export const CANCELLED_TOOL_META = 'sparkV2Cancelled';

export function toolEnd(update: { status?: string | null; _meta?: unknown }): StepEnd | undefined {
  if (update.status !== 'failed') return undefined;
  return objectFields(update._meta)[CANCELLED_TOOL_META] === true ? 'stopped' : 'failed';
}
