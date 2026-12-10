import type { GithubInboxItem } from '@spark-outpost/contracts';

export type FolderState =
  | { kind: 'missing'; projectId: string; path: string }
  | { kind: 'unlinked'; cloneUrl: string | null }
  | { kind: 'clone'; path: string; clones: number }
  | { kind: 'linked' };

export function cloneUrlOf(pullUrl: string): string | null {
  const match = /^(https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+)\/pull\/\d+\/?$/.exec(pullUrl);
  return match ? `${match[1]}.git` : null;
}

export function folderState(item: GithubInboxItem): FolderState {
  if (!item.projectId) return { kind: 'unlinked', cloneUrl: cloneUrlOf(item.url) };
  const folder = item.folder;
  if (folder?.missing) return { kind: 'missing', projectId: item.projectId, path: folder.path };
  if (folder && folder.clones > 1) {
    return { kind: 'clone', path: folder.path, clones: folder.clones };
  }
  return { kind: 'linked' };
}

export const branchProjectOf = (item: GithubInboxItem): string | null =>
  item.folder?.missing ? null : item.projectId;
