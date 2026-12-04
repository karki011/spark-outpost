import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { finished, spawnAsAgent } from './agent-run.ts';
import { HostedCheckoutError, hostedCheckouts, type HostedCheckout } from './layout.ts';
import { extractTar, SNAPSHOT_LIMITS, type StageLimits, type StageReport } from './tar-stage.ts';
import { trustedGit, type GitPlace } from './trusted-git.ts';

const TAR_OK = [0, 1];

export const AGENT_TAR_ARGS = [
  '-c',
  '-f',
  '-',
  '--format=pax',
  '--one-file-system',
  '--exclude=.git',
  '--exclude=node_modules',
];

export async function copyTreeInto(
  runKey: string,
  tree: string,
  files: string,
  limits: StageLimits = SNAPSHOT_LIMITS,
): Promise<StageReport> {
  const tar = spawnAsAgent(runKey, 'tar', [...AGENT_TAR_ARGS, '-C', tree, '.']);
  tar.stdin?.end();
  const done = finished(tar, TAR_OK);
  done.catch(() => undefined);
  try {
    const report = await extractTar(tar.stdout!, files, limits);
    tar.stdout?.resume();
    await done;
    return report;
  } catch (error) {
    tar.kill('SIGKILL');
    throw error;
  }
}

export interface StagedCopy {
  place: GitPlace;
  index: string;
  report: StageReport;
  discard: () => Promise<void>;
}

export async function stagedCopy(
  checkout: HostedCheckout,
  limits: StageLimits = SNAPSHOT_LIMITS,
): Promise<StagedCopy> {
  const layout = hostedCheckouts();
  if (!layout) throw new HostedCheckoutError('This Spark has no hosted checkouts.');
  const stage = await mkdtemp(join(layout.stages, 'copy-'));
  const discard = () => rm(stage, { recursive: true, force: true });
  try {
    const files = join(stage, 'files');
    await mkdir(files, { mode: 0o700 });
    const report = await copyTreeInto(checkout.id, checkout.tree, files, limits);
    return {
      place: { gitDir: checkout.gitDir, workTree: files },
      index: join(stage, 'index'),
      report,
      discard,
    };
  } catch (error) {
    await discard();
    throw error;
  }
}

async function gitlinksAt(place: GitPlace, head: string): Promise<string[]> {
  const listed = await trustedGit(place, ['ls-tree', '-r', '-z', head]);
  return listed
    .split('\0')
    .filter((entry) => entry.startsWith('160000 '))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1));
}

export async function treeOfCopy(copy: StagedCopy, head: string | null): Promise<string> {
  const env = { GIT_INDEX_FILE: copy.index };
  await trustedGit(copy.place, head ? ['read-tree', head] : ['read-tree', '--empty'], { env });
  const links = head ? await gitlinksAt(copy.place, head) : [];
  await trustedGit(
    copy.place,
    [
      'add',
      '-A',
      '--',
      '.',
      ':(exclude,glob)**/node_modules/**',
      ...links.map((link) => `:(exclude,literal)${link}`),
    ],
    { env },
  );
  return (await trustedGit(copy.place, ['write-tree'], { env })).trim();
}

export async function headOf(checkout: HostedCheckout, place: GitPlace): Promise<string | null> {
  const head = await trustedGit({ ...place, gitDir: checkout.gitDir }, [
    'rev-parse',
    '--verify',
    '-q',
    'HEAD^{commit}',
  ]).catch(() => '');
  return head.trim() || null;
}

export async function hostedWorkingTree(checkout: HostedCheckout): Promise<string> {
  const copy = await stagedCopy(checkout);
  try {
    return await treeOfCopy(copy, await headOf(checkout, copy.place));
  } finally {
    await copy.discard();
  }
}
