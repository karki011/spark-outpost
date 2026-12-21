import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { git, headCommit } from './snapshot.ts';

const run = promisify(execFile);

async function maybe(root: string, args: string[]): Promise<string | null> {
  try {
    return (await git(root, args)).trim() || null;
  } catch {
    return null;
  }
}

function lines(output: string | null): string[] {
  return (output ?? '').split('\n').filter((line) => line !== '');
}

async function sharedRefExclusions(root: string, stacked: readonly string[]): Promise<string[]> {
  const branch = await maybe(root, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const own = branch ? [branch, ...stacked] : [...stacked];
  return [
    ...own.map((name) => `--exclude=*/${name}`),
    '--remotes',
    ...own.map((name) => `--exclude=${name}`),
    '--branches',
    '--tags',
  ];
}

const MADE_HERE =
  /^(commit|cherry-pick|revert)\b|\((pick|reword|squash|fixup|continue)\)|: Merge made by/;

const LEFT_BRANCH = /^checkout: moving from (\S+) to \S+$/;
const BACK_TO_BRANCH = /^[\w -]*\(finish\): returning to refs\/heads\/(.+)$/;

async function commitsMadeHere(root: string): Promise<Set<string>> {
  const branch = await maybe(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const made = new Set<string>();
  if (!branch) return made;
  const rows = lines(await maybe(root, ['log', '-g', '--format=%H%x09%gs', 'HEAD']));
  let on: string | null = branch;
  for (const row of rows) {
    const [commit, subject] = row.split('\t');
    if (!commit || !subject) continue;
    if (on === branch && MADE_HERE.test(subject)) made.add(commit);
    const back = BACK_TO_BRANCH.exec(subject);
    if (back) {
      on = back[1] ?? null;
      continue;
    }
    const left = LEFT_BRANCH.exec(subject);
    if (left) on = left[1] ?? null;
  }
  return made;
}

async function importedCommits(
  root: string,
  start: string,
  head: string,
  stacked: readonly string[],
): Promise<string[]> {
  const arrived = lines(await maybe(root, ['rev-list', '--topo-order', head, '--not', start]));
  if (arrived.length === 0) return [];
  const shared = await sharedRefExclusions(root, stacked);
  const own = new Set(lines(await maybe(root, ['rev-list', head, '--not', start, ...shared])));
  const madeHere = await commitsMadeHere(root);
  return arrived.filter((commit) => !own.has(commit) && !madeHere.has(commit));
}

async function treeOf(root: string, commit: string): Promise<string | null> {
  return maybe(root, ['rev-parse', '--verify', '-q', `${commit}^{tree}`]);
}

async function mergedTree(root: string, ours: string, theirs: string, base?: string) {
  const forced = base ? [`--merge-base=${base}`] : [];
  try {
    const { stdout } = await run(
      'git',
      ['-C', root, 'merge-tree', '--write-tree', '--no-messages', ...forced, ours, theirs],
      { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    );
    return stdout.split('\n')[0]!.trim() || null;
  } catch {
    return null;
  }
}

const MERGE_PROBES = 8;
const REFLOG_ROW = /^([0-9a-f]+)\tHEAD@\{(\d+)\}$/;

async function headWhen(root: string, commit: string): Promise<string | null> {
  const time = Number(await maybe(root, ['show', '-s', '--format=%ct', commit]));
  if (!Number.isFinite(time)) return null;
  const rows = lines(await maybe(root, ['log', '-g', '--format=%H%x09%gd', '--date=unix', 'HEAD']));
  for (const row of rows) {
    const match = REFLOG_ROW.exec(row);
    const at = Number(match?.[2]);
    if (at === time) return null;
    if (at < time) return match![1]!;
  }
  return null;
}

async function newestImportIn(
  root: string,
  start: string,
  end: string,
  imports: readonly string[],
): Promise<string | null> {
  const headAtEnd = await headWhen(root, end);
  if (headAtEnd) {
    const reached = new Set(lines(await maybe(root, ['rev-list', headAtEnd, '--not', start])));
    return imports.find((commit) => reached.has(commit)) ?? null;
  }
  const endTree = await treeOf(root, end);
  for (const imported of imports.slice(0, MERGE_PROBES)) {
    if ((await mergedTree(root, end, imported)) === endTree) return imported;
  }
  return null;
}

async function startWorkOnto(root: string, snapshot: string, imported: string): Promise<string> {
  return (await mergedTree(root, imported, snapshot)) ?? imported;
}

async function runBase(
  root: string,
  snapshot: string,
  head: string | null,
  stacked: readonly string[],
  end: string | null = null,
): Promise<string> {
  if (!head) return snapshot;
  const start = await maybe(root, ['rev-parse', '--verify', '-q', `${snapshot}^1`]);
  if (!start || start === head) return snapshot;
  const imports = await importedCommits(root, start, head, stacked);
  const imported = end ? await newestImportIn(root, start, end, imports) : (imports[0] ?? null);
  if (!imported) return snapshot;
  return startWorkOnto(root, snapshot, imported);
}

export async function liveRunBase(
  root: string,
  snapshot: string,
  stacked: readonly string[] = [],
): Promise<string> {
  return runBase(root, snapshot, await headCommit(root), stacked);
}

export async function runBaseUntil(
  root: string,
  snapshot: string,
  until: string | null,
  stacked: readonly string[] = [],
): Promise<string> {
  if (!until) return liveRunBase(root, snapshot, stacked);
  const head = await maybe(root, ['rev-parse', '--verify', '-q', `${until}^1`]);
  return runBase(root, snapshot, head, stacked);
}

export async function revertBase(
  root: string,
  snapshot: string,
  until: string | null,
  end: string,
  stacked: readonly string[] = [],
): Promise<string> {
  const head = until
    ? await maybe(root, ['rev-parse', '--verify', '-q', `${until}^1`])
    : await headCommit(root);
  return runBase(root, snapshot, head, stacked, end);
}
