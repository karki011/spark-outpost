import { pushTargets } from '../approvals/git-commands.ts';
import type { Queryable } from '../persistence/db.ts';

export interface PushedBranch {
  name: string;
  cwd: string | null;
}

const PUSH_COMMANDS_READ = 50;
export const PUSHED_BRANCHES_MAX = 20;
const OUTPUT_TAIL_CHARS = 8000;
const BRANCH_NAME_MAX = 255;
const REF_FORBIDDEN = /[ ~^:?*[\\]|\.\.|@\{|\/\//;
const SPACE_CODE = 0x20;
const DELETE_CODE = 0x7f;

const hasControl = (name: string) =>
  [...name].some((char) => char.charCodeAt(0) < SPACE_CODE || char.charCodeAt(0) === DELETE_CODE);

export function isBranchName(name: string): boolean {
  if (name === '' || name === '@' || name.length > BRANCH_NAME_MAX) return false;
  if (name.startsWith('-') || REF_FORBIDDEN.test(name) || hasControl(name)) return false;
  if (name.startsWith('/') || name.endsWith('/') || name.endsWith('.')) return false;
  return name.split('/').every((part) => !part.startsWith('.') && !part.endsWith('.lock'));
}
const REF_LINE =
  /^\s*[*+=-]?\s*(?:\[new branch\]|[0-9a-f]{7,40}\.\.\.?[0-9a-f]{7,40})\s+\S+\s+->\s+(\S+)\s*$/;

interface PushRow {
  command: string;
  cwd: string | null;
  folder: string | null;
  output: string;
}

function namedBranches(command: string): string[] {
  return pushTargets(command).flatMap((target) =>
    target.widens ? [] : target.branches.filter((name): name is string => name !== null),
  );
}

function reportedBranches(output: string): string[] {
  return output.split('\n').flatMap((line) => {
    const name = REF_LINE.exec(line)?.[1]?.replace(/^refs\/heads\//, '');
    return name ? [name] : [];
  });
}

export function branchesOfPush(command: string, output: string): string[] {
  const names = [...namedBranches(command), ...reportedBranches(output)];
  return [...new Set(names)].filter(isBranchName);
}

export async function pushedBranches(
  db: Queryable,
  conversationId: string,
): Promise<PushedBranch[]> {
  const { rows } = await db.query<PushRow>(
    `SELECT command, cwd, folder, right(COALESCE(output, ''), $3) AS output FROM run_commands
     WHERE conversation_id = $1 AND command ~ '\\mgit\\M' AND command ~ '\\mpush\\M'
       AND COALESCE(exit_code, 0) = 0
     ORDER BY started_at DESC, id DESC LIMIT $2`,
    [conversationId, PUSH_COMMANDS_READ, OUTPUT_TAIL_CHARS],
  );
  const found = new Map<string, PushedBranch>();
  for (const row of rows) {
    for (const name of branchesOfPush(row.command, row.output)) {
      const cwd = row.folder ?? row.cwd;
      const key = `${cwd ?? ''}\u0000${name}`;
      if (!found.has(key)) found.set(key, { name, cwd });
    }
  }
  return [...found.values()].slice(0, PUSHED_BRANCHES_MAX);
}
