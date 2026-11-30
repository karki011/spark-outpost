import type { ChangeFolder } from '@spark-outpost/contracts';

export interface RepoRow {
  kind: 'repo';
  id: string;
  key: string;
  count: number;
  collapsed: boolean;
  level: 1;
  position: number;
  setSize: number;
  parent: null;
}

export interface RepoTailRow {
  kind: 'tail';
  header: number;
}

export interface FolderRow {
  kind: 'folder';
  key: string;
  path: string;
  repo: string | null;
  count: number;
  collapsed: boolean;
  level: 1 | 2;
  position: number;
  setSize: number;
  parent: number | null;
}

export interface FileRow {
  kind: 'file';
  index: number;
  level: 1 | 2 | 3;
  position: number;
  setSize: number;
  folder: string | null;
  parent: number | null;
}

export type TreeRow = RepoRow | RepoTailRow | FolderRow | FileRow;

export interface RowModel {
  count: number;
  at(row: number): TreeRow;
  rowOfFile(index: number): number | null;
}

export function folderKey(folder: Pick<ChangeFolder, 'path' | 'repo'>): string {
  return folder.repo ? `${folder.repo}\u0000${folder.path}` : folder.path;
}

export function repoKey(id: string): string {
  return `\u0000${id}`;
}

export function flatRows(total: number): RowModel {
  return {
    count: total,
    at: (row) => ({
      kind: 'file',
      index: row,
      level: 1,
      position: row + 1,
      setSize: total,
      folder: null,
      parent: null,
    }),
    rowOfFile: (index) => (index >= 0 && index < total ? index : null),
  };
}

function rowModel(rows: readonly TreeRow[], fileRows: ReadonlyMap<number, number>): RowModel {
  return {
    count: rows.length,
    at: (row) => rows[row]!,
    rowOfFile: (index) => fileRows.get(index) ?? null,
  };
}

interface Builder {
  rows: TreeRow[];
  fileRows: Map<number, number>;
}

function pushFiles(
  into: Builder,
  start: number,
  count: number,
  level: 2 | 3,
  folder: string | null,
  parent: number,
) {
  for (let offset = 0; offset < count; offset++) {
    into.fileRows.set(start + offset, into.rows.length);
    into.rows.push({
      kind: 'file',
      index: start + offset,
      level,
      position: offset + 1,
      setSize: count,
      folder,
      parent,
    });
  }
}

function pushRepoFiles(
  into: Builder,
  folders: readonly ChangeFolder[],
  count: number,
  parent: number,
) {
  let position = 0;
  for (const folder of folders) {
    for (let offset = 0; offset < folder.count; offset++) {
      position += 1;
      into.fileRows.set(folder.start + offset, into.rows.length);
      into.rows.push({
        kind: 'file',
        index: folder.start + offset,
        level: 2,
        position,
        setSize: count,
        folder: null,
        parent,
      });
    }
  }
}

function pushFolders(
  into: Builder,
  folders: readonly ChangeFolder[],
  collapsed: ReadonlySet<string>,
  parent: number | null,
) {
  folders.forEach((folder, folderIndex) => {
    const key = folderKey(folder);
    const shut = collapsed.has(key);
    const row = into.rows.length;
    into.rows.push({
      kind: 'folder',
      key,
      path: folder.path,
      repo: folder.repo ?? null,
      count: folder.count,
      collapsed: shut,
      level: parent === null ? 1 : 2,
      position: folderIndex + 1,
      setSize: folders.length,
      parent,
    });
    if (!shut) pushFiles(into, folder.start, folder.count, parent === null ? 2 : 3, key, row);
  });
}

export function groupedRows(
  folders: readonly ChangeFolder[],
  collapsed: ReadonlySet<string>,
): RowModel {
  const into: Builder = { rows: [], fileRows: new Map() };
  pushFolders(into, folders, collapsed, null);
  return rowModel(into.rows, into.fileRows);
}

function byRepo(folders: readonly ChangeFolder[]): [string, ChangeFolder[]][] {
  const groups = new Map<string, ChangeFolder[]>();
  for (const folder of folders) {
    const id = folder.repo ?? '';
    const group = groups.get(id);
    if (group) group.push(folder);
    else groups.set(id, [folder]);
  }
  return [...groups];
}

export function repoRows(
  folders: readonly ChangeFolder[],
  collapsed: ReadonlySet<string>,
  showFolders: boolean,
): RowModel {
  const into: Builder = { rows: [], fileRows: new Map() };
  const groups = byRepo(folders);
  groups.forEach(([id, group], repoIndex) => {
    const key = repoKey(id);
    const shut = collapsed.has(key);
    const count = group.reduce((sum, folder) => sum + folder.count, 0);
    const header = into.rows.length;
    into.rows.push({
      kind: 'repo',
      id,
      key,
      count,
      collapsed: shut,
      level: 1,
      position: repoIndex + 1,
      setSize: groups.length,
      parent: null,
    });
    into.rows.push({ kind: 'tail', header });
    if (shut) return;
    if (showFolders) pushFolders(into, group, collapsed, header);
    else pushRepoFiles(into, group, count, header);
  });
  return rowModel(into.rows, into.fileRows);
}

export function fileIndexAt(model: RowModel, row: number): number | null {
  const found = model.at(row);
  return found.kind === 'file' ? found.index : null;
}

export function parentRow(model: RowModel, row: number): number | null {
  const found = model.at(row);
  if (found.kind === 'tail') return null;
  return found.parent;
}

export function landingRow(model: RowModel, row: number, step: number): number {
  const found = model.at(row);
  if (found.kind !== 'tail') return row;
  if (step > 0 && row + 1 < model.count) return row + 1;
  return found.header;
}
