import type { ApprovalRequest } from '../approvals/decide.ts';
import { argumentWords, commandTree, SHELLS } from '../approvals/command-tree.ts';
import {
  programName,
  resolveCommandPath,
  splitCommandLine,
  unwrapCommand,
  type CommandScope,
} from '../approvals/commands.ts';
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

export function targets(request: ApprovalRequest): Target[] {
  const command = withResolvedVariables(request).command;
  if (!command || !command.includes('git')) return [];
  const script = withoutDataHeredocs(command);
  const tree = commandTree(script);
  const expected = tree.commands.filter((program) => {
    if (programName(program).replace(/\.exe$/i, '') !== 'git') return false;
    const sub = gitSubcommand(argumentWords(tree, program).slice(1));
    return sub && discards(sub.name, sub.rest);
  });
  if (!expected.length) return [];
  const targets: Target[] = [];
  const directory = (cwd: Directory, dir: Directory) =>
    cwd && dir && !/[$`*?[{]|^-$/.test(dir)
      ? resolveCommandPath(dir, cwd, request.home)
      : undefined;
  function scan(script: string, initial: Stack, depth: number) {
    if (depth > 3) throw new Error('Nested shell');
    const stacks = new Map<CommandScope, Stack>();
    function stackFor(scope: CommandScope): Stack {
      const seen = stacks.get(scope);
      if (seen) return seen;
      const source = scope.parent ? stackFor(scope.parent) : initial;
      const stack = { cwd: source.cwd, previous: [...source.previous] };
      stacks.set(scope, stack);
      return stack;
    }
    for (const { tokens, redirected, scope } of splitCommandLine(script)) {
      const stack = stackFor(scope);
      const { program, directories } = unwrapCommand(
        tokens.filter((_, i) => !redirected.includes(i)),
      );
      const tool = programName(program).replace(/\.exe$/i, '');
      const args = program.slice(1);
      let folder = directories.reduce<Directory>(directory, stack.cwd);
      if (tool === 'popd') {
        stack.cwd = args.length ? undefined : stack.previous.pop();
        continue;
      }
      if (tool === 'cd' || tool === 'pushd') {
        if (tool === 'pushd') stack.previous.push(stack.cwd);
        const dir =
          args.filter((v) => v !== '--').at(-1) ?? (tool === 'cd' ? request.home : undefined);
        stack.cwd = directory(folder, dir);
        continue;
      }
      if (SHELLS.has(tool)) {
        const index = args.findIndex((v) => /^-[a-z]*c[a-z]*$/.test(v));
        if (index >= 0 && args[index + 1])
          scan(args[index + 1]!, { cwd: folder, previous: [] }, depth + 1);
      }
      if (tool !== 'git') continue;
      const sub = gitSubcommand(args);
      if (!sub || !discards(sub.name, sub.rest)) continue;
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
  }
  scan(script, { cwd: request.cwd ?? request.roots[0]?.path, previous: [] }, 0);
  if (targets.length !== expected.length) throw new Error('Unknown discard scope');
  return targets;
}
