import type { GithubReview, GithubReviewStep } from '@spark-outpost/contracts';

export function reviewStep(overrides: Partial<GithubReviewStep> = {}): GithubReviewStep {
  return {
    stepId: 'read',
    label: 'Read the change',
    state: 'succeeded',
    outcome: 'done',
    notChecked: [],
    refused: [],
    startedAt: '2026-11-15T14:00:00Z',
    finishedAt: '2026-11-15T14:00:48Z',
    ...overrides,
  };
}

export function review(overrides: Partial<GithubReview> = {}): GithubReview {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    pull: 'acme/api#1',
    headSha: 'a41c9e2000000000000000000000000000000000',
    reviewer: { kind: 'spark', id: 's1', name: 'Wren' },
    state: 'done',
    body: null,
    error: null,
    requestedAt: '2026-11-15T13:59:00Z',
    startedAt: '2026-11-15T14:00:00Z',
    finishedAt: '2026-11-15T14:03:52Z',
    posted: [],
    costUsd: null,
    tokens: null,
    startedFrom: null,
    chatId: null,
    steps: [],
    folderNote: null,
    workflowRunId: '22222222-2222-4222-8222-222222222222',
    fromLink: false,
    ...overrides,
  };
}
