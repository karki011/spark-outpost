import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GithubLinkedPull } from '@spark-outpost/contracts';
import { linkedRow } from '../pull-rows.ts';
import { draftInChat } from './SendToChat.tsx';

const updateChatSettings = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const queueDraftWithFiles = vi.hoisted(() => vi.fn());
vi.mock('../../api/client.ts', () => ({
  useApi: () => ({ updateChatSettings }),
  newDraftId: () => 'draft-1',
}));
vi.mock('../../chat/composer/pending-draft.ts', () => ({ queueDraftWithFiles }));

afterEach(() => {
  updateChatSettings.mockClear();
  queueDraftWithFiles.mockClear();
});

const pull = (projectId: string | null): GithubLinkedPull => ({
  id: 'acme/api#7',
  url: 'https://github.com/acme/api/pull/7',
  repo: 'acme/api',
  number: 7,
  title: 'Rotate refresh tokens',
  author: 'noor',
  headSha: 'a'.repeat(40),
  requestedAt: '2026-11-15T13:00:00Z',
  projectId,
  review: {
    state: 'done',
    headSha: 'a'.repeat(40),
    stale: false,
    posted: null,
    counts: { critical: 0, high: 0, medium: 1, low: 0 },
    notChecked: 0,
    outcome: 'done',
    step: null,
  },
});

const file = new File(['note'], 'review-pr-7.md', { type: 'text/markdown' });

describe('Send to chat for a review started from a pasted link', () => {
  it('opens the draft in the project linked to the review’s repository', async () => {
    expect(await draftInChat({ updateChatSettings }, linkedRow(pull('p1')), file)).toBe('draft-1');
    expect(updateChatSettings).toHaveBeenCalledWith('draft-1', { projectIds: ['p1'] });
    expect(queueDraftWithFiles).toHaveBeenCalledWith(
      'draft-1',
      'Pull request acme/api#7: https://github.com/acme/api/pull/7\n\n',
      [file],
    );
  });

  it('opens the draft with no project when no linked project has that repository', async () => {
    expect(await draftInChat({ updateChatSettings }, linkedRow(pull(null)), file)).toBe('draft-1');
    expect(updateChatSettings).not.toHaveBeenCalled();
    expect(queueDraftWithFiles).toHaveBeenCalledTimes(1);
  });
});
