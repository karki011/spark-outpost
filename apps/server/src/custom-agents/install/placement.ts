import { chmod, lstat, mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AgentInstallError } from './engine-types.ts';

const STAGING = '.staging';
const INSTALL_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/;

export interface StagingPaths {
  folder: string;
  partial: string;
  download: string;
  unpacked: string;
  replaced: string;
}

export function stagingRoot(root: string): string {
  return join(root, STAGING);
}

export function stagingPaths(root: string, installId: string): StagingPaths {
  if (!INSTALL_ID.test(installId)) throw new Error('An install id can’t name a folder.');
  const folder = join(stagingRoot(root), installId);
  return {
    folder,
    partial: join(folder, 'download.partial'),
    download: join(folder, 'download'),
    unpacked: join(folder, 'unpacked'),
    replaced: join(folder, 'replaced'),
  };
}

export async function isRealFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function ownFolder(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  if (await isRealFolder(path)) return;
  throw new AgentInstallError(
    'unexpected',
    `${path} is a link, so Spark won’t install into it. Remove the link, then try again.`,
  );
}

export async function openStaging(root: string, installId: string): Promise<StagingPaths> {
  const paths = stagingPaths(root, installId);
  await ownFolder(root);
  await ownFolder(stagingRoot(root));
  await ownFolder(paths.folder);
  return paths;
}

export async function putInPlace(
  root: string,
  paths: Pick<StagingPaths, 'unpacked' | 'replaced'>,
  final: string,
): Promise<void> {
  await ownFolder(root);
  await ownFolder(dirname(final));
  const replacing = await exists(final);
  if (replacing) await rename(final, paths.replaced);
  try {
    await rename(paths.unpacked, final);
  } catch (error) {
    if (replacing) await rename(paths.replaced, final);
    throw error;
  }
}

async function openFolders(folder: string): Promise<void> {
  await chmod(folder, 0o700);
  for (const child of await readdir(folder, { withFileTypes: true })) {
    if (child.isDirectory()) await openFolders(join(folder, child.name));
  }
}

export async function removeFolder(folder: string): Promise<void> {
  if (!(await isRealFolder(folder))) return;
  try {
    await rm(folder, { recursive: true, force: true });
  } catch {
    await openFolders(folder);
    await rm(folder, { recursive: true, force: true });
  }
}

export async function removeIfEmpty(folder: string): Promise<void> {
  await rmdir(folder).catch(() => {});
}

export type Lock = <T>(work: () => Promise<T>) => Promise<T>;

export function createLock(): Lock {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const turn = last.then(work, work);
    last = turn.catch(() => {});
    return turn;
  };
}
