// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LineCommentBar } from './LineComment.tsx';
import type { LineSelection } from './line-selection.ts';

afterEach(cleanup);

const selection: LineSelection = { side: 'new', from: 43, to: 45, text: 'a\nb\nc' };

function bar(props: Partial<Parameters<typeof LineCommentBar>[0]> = {}) {
  const handlers = { onStart: vi.fn(), onCancel: vi.fn(), onAdd: vi.fn() };
  render(
    <LineCommentBar
      path="src/app.ts"
      selection={selection}
      commenting={false}
      added={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('LineCommentBar', () => {
  it('shows nothing until lines are selected', () => {
    bar({ selection: null });
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the selected lines and offers Comment', () => {
    const { onStart } = bar();
    expect(screen.getByRole('status').textContent).toBe('Lines 43–45 selected');
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('says when the lines are from before the change', () => {
    bar({ selection: { ...selection, side: 'old', from: 7, to: 7 } });
    expect(screen.getByRole('status').textContent).toBe('Line 7 before the change selected');
  });

  it('adds the note with the file, lines and code', () => {
    const { onAdd } = bar({ commenting: true });
    const card = screen.getByRole('region', { name: 'Comment on lines 43–45' });
    const note = screen.getByRole('textbox', { name: 'What should change here?' });
    expect(card.contains(note)).toBe(true);
    expect(document.activeElement).toBe(note);
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add to message' });
    expect(add.disabled).toBe(true);
    fireEvent.change(note, { target: { value: '  Group only when two share it.  ' } });
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith({
      where: 'src/app.ts, lines 43–45',
      text: 'a\nb\nc',
      note: 'Group only when two share it.',
    });
  });

  it('cancels with the button or Escape without closing what is around it', () => {
    const { onCancel } = bar({ commenting: true });
    const note = screen.getByRole('textbox', { name: 'What should change here?' });
    const notPrevented = fireEvent.keyDown(note, { key: 'Escape' });
    expect(notPrevented).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('confirms a comment that was added', () => {
    bar({ selection: null, added: true });
    expect(screen.getByRole('status').textContent).toBe('Added to your message.');
  });
});
