import { HostedCheckoutError, hostedCheckouts, type HostedCheckout } from './layout.ts';
import { trustedGit } from './trusted-git.ts';

const HISTORY_COMMANDS = new Set([
  'rev-parse',
  'update-ref',
  'symbolic-ref',
  'for-each-ref',
  'commit-tree',
  'diff',
  'show',
  'cat-file',
  'ls-tree',
  'merge-base',
  'log',
  'rev-list',
  'branch',
  'name-rev',
]);

const WORKTREE_COMMANDS = new Set(['list', 'prune']);

const TREE_FLAGS = new Set([
  '--show-toplevel',
  '--show-prefix',
  '--show-cdup',
  '--is-inside-work-tree',
  '--no-index',
  '--git-path',
]);

export function historyOnly(args: readonly string[]): boolean {
  const [command, sub] = args;
  if (!command) return false;
  if (args.some((arg) => TREE_FLAGS.has(arg))) return false;
  if (command === 'worktree') return sub !== undefined && WORKTREE_COMMANDS.has(sub);
  return HISTORY_COMMANDS.has(command);
}

export function emptyTree(): string {
  const layout = hostedCheckouts();
  if (!layout) throw new HostedCheckoutError('This Spark has no hosted checkouts.');
  return layout.empty;
}

export function hostedHistoryGit(
  checkout: HostedCheckout,
  args: readonly string[],
  env: Record<string, string> = {},
): Promise<string> {
  if (!historyOnly(args)) {
    throw new HostedCheckoutError(
      `Spark does not run git ${args[0] ?? ''} against a hosted run’s files.`,
    );
  }
  return trustedGit({ gitDir: checkout.gitDir, workTree: emptyTree() }, args, { env });
}
