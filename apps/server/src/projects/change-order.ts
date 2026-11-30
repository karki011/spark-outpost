import type { ChangeFolder } from '@spark-outpost/contracts';
import type { SetEntry } from './change-sets.ts';

function folderOf(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

function segments(folder: string): string[] {
  return folder === '' ? [] : folder.split('/');
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareFolders(left: readonly string[], right: readonly string[]): number {
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index++) {
    const order = compareText(left[index]!, right[index]!);
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

export function byPlace(a: SetEntry, b: SetEntry): number {
  if (a.order !== b.order) return a.order - b.order;
  const left = a.listed.file.path;
  const right = b.listed.file.path;
  const folders = compareFolders(segments(folderOf(left)), segments(folderOf(right)));
  return folders !== 0 ? folders : compareText(left, right);
}

export function foldersOf(entries: readonly SetEntry[]): ChangeFolder[] {
  const folders: ChangeFolder[] = [];
  entries.forEach((entry, index) => {
    const folder = folderOf(entry.listed.file.path);
    const last = folders.at(-1);
    if (last?.path === folder && last.repo === entry.repo) last.count++;
    else {
      folders.push({
        path: folder,
        ...(entry.repo === undefined ? {} : { repo: entry.repo }),
        start: index,
        count: 1,
      });
    }
  });
  return folders;
}
