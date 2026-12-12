// @vitest-environment jsdom
import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_LABEL, SearchField } from './SearchField.tsx';

afterEach(cleanup);

interface FieldProps {
  onReviewLink?: (link: string) => void;
  onQuery?: (query: string) => void;
  error?: string | null;
  busy?: boolean;
}

function Field({
  onReviewLink = () => undefined,
  onQuery,
  error = null,
  busy = false,
}: FieldProps) {
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  return (
    <SearchField
      query={query}
      inputRef={ref}
      linkMode="Diff only"
      busy={busy}
      error={error}
      onQuery={(next) => {
        setQuery(next);
        onQuery?.(next);
      }}
      onReviewLink={onReviewLink}
    />
  );
}

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: SEARCH_LABEL });
const type = (value: string) => fireEvent.change(input(), { target: { value } });

describe('the search and paste field', () => {
  it('filters as you type and offers no review for plain text', () => {
    const onQuery = vi.fn();
    const onReviewLink = vi.fn();
    render(<Field onQuery={onQuery} onReviewLink={onReviewLink} />);
    expect(input().placeholder).toBe('Search pull requests or paste a link');
    type('token');
    expect(onQuery).toHaveBeenLastCalledWith('token');
    expect(screen.queryByText('Review this pull request')).toBeNull();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onReviewLink).not.toHaveBeenCalled();
  });

  it('offers to review a pasted pull request link and starts on Return', () => {
    const onReviewLink = vi.fn();
    render(<Field onReviewLink={onReviewLink} />);
    type(' github.com/tessellate/atlas-ui/pull/77 ');
    expect(screen.getByText('Review this pull request')).toBeTruthy();
    expect(screen.getByText('tessellate/atlas-ui #77 · Diff only')).toBeTruthy();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onReviewLink).toHaveBeenCalledWith('github.com/tessellate/atlas-ui/pull/77');
  });

  it('starts from a click on the offer too, once', () => {
    const onReviewLink = vi.fn();
    render(<Field onReviewLink={onReviewLink} />);
    type('https://github.com/tessellate/atlas-ui/pull/77/files');
    fireEvent.click(screen.getByRole('button', { name: /Review this pull request/ }));
    expect(onReviewLink).toHaveBeenCalledTimes(1);
  });

  it('does not start a second review while one is starting', () => {
    const onReviewLink = vi.fn();
    render(<Field onReviewLink={onReviewLink} busy />);
    type('https://github.com/tessellate/atlas-ui/pull/77');
    expect(screen.getByText('Starting the review…')).toBeTruthy();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onReviewLink).not.toHaveBeenCalled();
  });

  it('is no link for an issue or a bare repository', () => {
    render(<Field />);
    type('https://github.com/tessellate/atlas-ui/issues/77');
    expect(screen.queryByText('Review this pull request')).toBeNull();
    type('tessellate/atlas-ui');
    expect(screen.queryByText('Review this pull request')).toBeNull();
  });

  it('clears with Escape or the clear button and says why a review did not start', () => {
    render(<Field error="Pick a Spark or workflow to review with first." />);
    expect(screen.getByRole('alert').textContent).toBe(
      'Pick a Spark or workflow to review with first.',
    );
    type('token');
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().value).toBe('');
    type('token');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(input().value).toBe('');
  });
});
