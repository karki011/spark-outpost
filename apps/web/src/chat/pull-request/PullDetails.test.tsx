// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PrWatch } from '@spark-outpost/contracts';
import { takeDraft } from '../composer/pending-draft.ts';
import { PullDetails } from './PullDetails.tsx';
import { watch } from './watch-fixture.ts';

const details: PrWatch['details'] = {
  checkRuns: [
    { name: 'unit', url: null, state: 'failing', summary: '1 test failed' },
    { name: 'lint', url: null, state: 'passing', summary: null },
  ],
  reviewers: [],
  threads: [
    {
      key: 't1',
      author: 'alice',
      path: 'src/notes.ts',
      line: 4,
      excerpt: 'Rename this.',
      url: null,
      at: null,
      status: 'needs_you',
    },
    {
      key: 't2',
      author: 'bob',
      path: null,
      line: null,
      excerpt: 'Why two loops?',
      url: null,
      at: null,
      status: 'needs_you',
    },
  ],
  threadCount: 2,
};

const open = watch({ checks: 'failing', details });
const boxes = () => screen.getAllByRole<HTMLInputElement>('checkbox');
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const addButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /^Add .*to message$/ });

afterEach(() => {
  cleanup();
  takeDraft(open.conversationId);
});

describe('PullDetails feedback selection', () => {
  it('offers a labelled checkbox for each failing check and open comment only', () => {
    render(<PullDetails watch={open} />);
    expect(boxes().map((each) => each.getAttribute('aria-label'))).toEqual([
      'Select failing check unit',
      'Select comment from alice · src/notes.ts:4',
      'Select comment from bob',
    ]);
  });

  it('keeps the button disabled until something is selected', () => {
    render(<PullDetails watch={open} />);
    expect(addButton().disabled).toBe(true);
    expect(addButton().textContent).toBe('Add items to message');
    fireEvent.click(box('Select failing check unit'));
    expect(addButton().disabled).toBe(false);
    expect(addButton().textContent).toBe('Add 1 item to message');
  });

  it('fills the message box without sending, then clears the selection', () => {
    render(<PullDetails watch={open} />);
    fireEvent.click(box('Select failing check unit'));
    fireEvent.click(box('Select comment from bob'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 items to message' }));
    const pending = takeDraft(open.conversationId);
    expect(pending?.afterTyped).toBe(true);
    expect(pending?.text).toContain('> Check: unit');
    expect(pending?.text).toContain('> Why two loops?');
    expect(pending?.text).not.toContain('Rename this.');
    expect(boxes().some((each) => each.checked)).toBe(false);
    expect(addButton().disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(
      '2 items added to your message. Not sent yet.',
    );
  });

  it('selects everything and clears it again', () => {
    render(<PullDetails watch={open} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select all 3' }));
    expect(addButton().textContent).toBe('Add 3 items to message');
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(addButton().disabled).toBe(true);
  });

  it('offers no selection on a merged pull request', () => {
    render(<PullDetails watch={{ ...open, prState: 'merged' }} />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /to message$/ })).toBeNull();
  });
});
