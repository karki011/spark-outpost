import type { ApprovalRequest } from '../approvals/decide.ts';
import { argumentWords, commandTree, findActions, SHELLS } from '../approvals/command-tree.ts';
import { DYNAMIC, parseShell } from '../approvals/shell-parse.ts';
import { programName, resolveCommandPath, unwrapCommand } from '../approvals/commands.ts';
import { toNativePath } from '../approvals/gate-path.ts';
import { gitSubcommand } from '../approvals/git-commands.ts';
import { withoutDataHeredocs } from '../approvals/inline-code.ts';
import { withResolvedVariables } from '../approvals/shell-variables.ts';

interface Target {
  folder: string;
  stash: string | null;
}

function discards(name: string, rest: string[]) {
  if (rest.includes('--help')) return false;
  if (name === 'clean')
    return !rest.some((word) => word === '--dry-run' || /^-[dfiqxX]*n/.test(word));
  if (name === 'checkout') return rest.includes('--');
  if (name === 'reset') return rest.includes('--hard');
  if (name === 'stash') return rest[0] === 'drop';
  return name === 'restore';
}

type Directory = string | undefined;
interface Stack {
  cwd: Directory;
  previous: Directory[];
}

export async function targets(request: ApprovalRequest): Promise<Target[]> {
  const command = withResolvedVariables(request).command;
  if (!command) return [];
  const script = withoutDataHeredocs(command);
  const normalized = script.replace(/["'\\\r\n]/g, '').toLowerCase();
  if (!normalized.includes('git')) return [];
  const fromFind = new Set<string[]>();
  const tree = commandTree(script, fromFind);
  const expected = tree.commands.filter((program) => {
    if (programName(program).replace(/\.exe$/i, '') !== 'git') return false;
    const sub = gitSubcommand(argumentWords(tree, program).slice(1));
    return sub && discards(sub.name, sub.rest);
  });
  if (!expected.length && !/clean|restore|checkout|reset|stash/.test(normalized)) return [];
  if (tree.opaque) throw new Error('Unknown discard scope');
  const expectedNested = expected.filter((program) => fromFind.has(program)).length;
  const nested = new Set<Target>();
  const targets: Target[] = [];
  const directory = (cwd: Directory, dir: Directory) =>
    cwd && dir && !dir.includes(DYNAMIC) && !/[$`*?[{]|^-$/.test(dir)
      ? resolveCommandPath(dir, cwd, request.home)
      : undefined;
  async function scan(script: string, initial: Stack, depth: number): Promise<void> {
    if (depth > 3) throw new Error('Nested shell');
    const parsed = await parseShell(script, true);
    if (!parsed || parsed.unknown.includes('unparsed')) throw new Error('Unknown discard scope');
    const stacks = new Map<number, Stack>();
    for (const { words, scope } of parsed.commands) {
      let stack = initial;
      for (const id of scope ?? []) {
        const child: Stack = stacks.get(id) ?? { cwd: stack.cwd, previous: [...stack.previous] };
        stacks.set(id, child);
        stack = child;
      }
      await inspect(
        words.map((word) => word.text),
        stack,
        depth,
      );
    }
  }
  async function inspect(tokens: string[], stack: Stack, depth: number): Promise<void> {
    if (depth > 3) throw new Error('Nested command');
    const { program, directories } = unwrapCommand(tokens);
    const tool = programName(program).replace(/\.exe$/i, '');
    const args = program.slice(1);
    let folder = directories.reduce<Directory>(directory, stack.cwd);
    if (tool === 'popd') {
      stack.cwd = args.length ? undefined : stack.previous.pop();
      return;
    }
    if (tool === 'cd' || tool === 'pushd') {
      if (tool === 'pushd') stack.previous.push(stack.cwd);
      const dir =
        args.filter((v) => v !== '--').at(-1) ?? (tool === 'cd' ? request.home : undefined);
      stack.cwd = directory(folder, dir);
      return;
    }
    if (SHELLS.has(tool)) {
      const index = args.findIndex((v) => /^-[a-z]*c[a-z]*$/.test(v));
      if (index >= 0 && args[index + 1])
        await scan(args[index + 1]!, { cwd: folder, previous: [] }, depth + 1);
    }
    if (tool === 'eval') await scan(args.join(' '), stack, depth + 1);
    if (tool === 'find') {
      for (const action of findActions(args)) {
        const cwd = action.dynamicDirectory ? undefined : folder;
        const before = targets.length;
        await inspect(action.argv, { cwd, previous: [] }, depth + 1);
        for (const target of targets.slice(before)) {
          if (target.stash) throw new Error('Unknown stash drop count');
          nested.add(target);
        }
      }
    }
    if (tool !== 'git') return;
    const sub = gitSubcommand(args);
    if (!sub || !discards(sub.name, sub.rest)) return;
    for (let i = 0; i < args.length - sub.rest.length - 1; i++) {
      const flag = args[i]!;
      if (flag === '-c') {
        i++;
        continue;
      }
      if (flag.startsWith('--git-dir') || flag.startsWith('--work-tree'))
        throw new Error('Explicit Git directories');
      if (!flag.startsWith('-C')) continue;
      const dir = flag.slice(2) || args[++i];
      folder = directory(folder, dir);
    }
    if (!folder) throw new Error('Unknown checkout');
    const stash =
      sub.name === 'stash'
        ? (sub.rest.slice(1).find((word) => !word.startsWith('-')) ?? 'stash@{0}')
        : null;
    targets.push({ folder: toNativePath(folder), stash });
  }
  await scan(script, { cwd: request.cwd ?? request.roots[0]?.path, previous: [] }, 0);
  if (targets.length !== expected.length || nested.size !== expectedNested)
    throw new Error('Unknown discard scope');
  return targets;
}
