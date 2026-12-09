import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
  GITHUB_REPO_SLUG,
  isTerminalRunStatus,
  type CloneJob,
  type RunStatus,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import type { CloneJobs } from '../projects/clone/clone-jobs.ts';
import { chatFolderIds, chatHome, removeChatFolder } from './folders.ts';

export function chatResearchBase(
  dataDir: string,
  channel: string,
  temp = realpathSync(tmpdir()),
): string {
  const instance = createHash('sha256').update(dataDir).digest('hex').slice(0, 12);
  return join(temp, 'spark-outpost-research', instance, channel);
}

export function reviewStepCopies(base: string): string {
  return join(base, 'review-steps');
}

export async function removeReviewStepCopies(base: string, stepRunId: string): Promise<void> {
  await removeChatFolder(reviewStepCopies(base), stepRunId);
}

export async function sweepReviewStepCopies(db: Queryable, base: string): Promise<number> {
  const ids = await chatFolderIds(reviewStepCopies(base));
  if (ids.length === 0) return 0;
  const { rows } = await db.query<{ id: string; status: RunStatus }>(
    'SELECT id, status FROM runs WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const running = new Set(
    rows.filter((row) => !isTerminalRunStatus(row.status)).map((row) => row.id),
  );
  const gone = ids.filter((id) => !running.has(id));
  for (const id of gone) await removeReviewStepCopies(base, id);
  return gone.length;
}

export function researchCopyFolder(base: string, conversationId: string, slug: string): string {
  if (!GITHUB_REPO_SLUG.test(slug)) throw new Error(`Not a GitHub repo: ${slug}`);
  const [owner = '', repo = ''] = slug.split('/');
  return join(chatHome(base, conversationId), owner, repo);
}

const readyMark = (folder: string) => `${folder}.ready`;

async function exists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}

export async function readyResearchCopy(
  base: string,
  conversationId: string,
  slug: string,
): Promise<string | null> {
  const folder = researchCopyFolder(base, conversationId, slug);
  const [marked, cloned] = await Promise.all([
    exists(readyMark(folder)),
    exists(join(folder, '.git', 'HEAD')),
  ]);
  return marked && cloned ? folder : null;
}

export async function researchCopySettled(
  clones: CloneJobs,
  job: CloneJob,
): Promise<CloneJob | null> {
  const settled = await clones.settled(job.id);
  if (settled?.status === 'done') await writeFile(readyMark(job.destination), '');
  return settled;
}

const startingCopies = new Map<string, Promise<CloneJob>>();

export async function startResearchCopy(
  clones: CloneJobs,
  base: string,
  conversationId: string,
  slug: string,
  url: string,
): Promise<CloneJob> {
  const folder = researchCopyFolder(base, conversationId, slug);
  const starting = startingCopies.get(folder);
  if (starting) return starting;
  const started = freshCopy(clones, base, folder, url);
  startingCopies.set(folder, started);
  try {
    return await started;
  } finally {
    startingCopies.delete(folder);
  }
}

async function freshCopy(
  clones: CloneJobs,
  base: string,
  folder: string,
  url: string,
): Promise<CloneJob> {
  const running = clones
    .list()
    .find((job) => job.destination === folder && job.status === 'cloning');
  if (running) return running;
  await rm(readyMark(folder), { force: true });
  await rm(folder, { recursive: true, force: true });
  await mkdir(base, { recursive: true, mode: 0o700 });
  await mkdir(dirname(folder), { recursive: true, mode: 0o700 });
  const request = { url, parentPath: dirname(folder), name: basename(folder) };
  const { job, started } = await clones.start(request, { destination: folder });
  if (started) {
    void researchCopySettled(clones, job).catch((error: unknown) => console.error(error));
  }
  return job;
}
