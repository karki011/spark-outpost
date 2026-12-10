import { describe, expect, it } from 'vitest';
import { inboxItem } from './inbox-item-fixture.ts';
import { branchProjectOf, cloneUrlOf, folderState } from './linked-folder.ts';

describe('the linked folder of a pull request', () => {
  it('offers the repository to clone when it is not linked', () => {
    const item = inboxItem({ url: 'https://github.com/acme/api/pull/12', projectId: null });
    expect(folderState(item)).toEqual({
      kind: 'unlinked',
      cloneUrl: 'https://github.com/acme/api.git',
    });
    expect(cloneUrlOf('https://github.com/acme/api/issues/12')).toBeNull();
  });

  it('reports a missing folder and starts chats without its branch', () => {
    const item = inboxItem({
      projectId: 'p1',
      folder: { path: '~/code/api', missing: true, clones: 1 },
    });
    expect(folderState(item)).toEqual({ kind: 'missing', projectId: 'p1', path: '~/code/api' });
    expect(branchProjectOf(item)).toBeNull();
  });

  it('names the folder when several clones are linked', () => {
    const item = inboxItem({
      projectId: 'p1',
      folder: { path: '~/code/api-2', missing: false, clones: 2 },
    });
    expect(folderState(item)).toEqual({ kind: 'clone', path: '~/code/api-2', clones: 2 });
    expect(branchProjectOf(item)).toBe('p1');
  });
});
