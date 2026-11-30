import type { ListedFile } from './change-list.ts';
import { git } from './snapshot.ts';

const PATHS_PER_CALL = 200;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

async function trackedAmong(root: string, paths: readonly string[]): Promise<Set<string>> {
  const tracked = new Set<string>();
  for (const part of chunks(paths, PATHS_PER_CALL)) {
    const literal = part.map((target) => `:(literal)${target}`);
    const output = await git(root, ['ls-files', '-z', '--cached', '--', ...literal]);
    for (const name of output.split('\0')) if (name) tracked.add(name);
  }
  return tracked;
}

export async function markUntracked(
  root: string,
  files: readonly ListedFile[],
): Promise<ListedFile[]> {
  const added = files.filter((listed) => listed.file.change === 'added').map((l) => l.file.path);
  if (added.length === 0) return [...files];
  const tracked = await trackedAmong(root, added).catch(() => null);
  if (!tracked) return [...files];
  return files.map((listed) =>
    listed.file.change === 'added' && !tracked.has(listed.file.path)
      ? { ...listed, untracked: true }
      : listed,
  );
}
