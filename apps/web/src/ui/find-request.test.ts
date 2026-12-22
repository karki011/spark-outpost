import { describe, expect, it } from 'vitest';
import { nextFindRequest } from './find-request.ts';

describe('find requests', () => {
  it('numbers each request after the one before, so a repeat still counts', () => {
    const first = nextFindRequest(null, 'open');
    expect(first).toEqual({ id: 1, kind: 'open' });
    expect(nextFindRequest(first, 'open')).toEqual({ id: 2, kind: 'open' });
  });

  it('carries the text of its own request only', () => {
    const selection = nextFindRequest(null, 'selection', 'deploy');
    expect(selection).toEqual({ id: 1, kind: 'selection', text: 'deploy' });
    expect(nextFindRequest(selection, 'next')).toEqual({ id: 2, kind: 'next' });
  });
});
