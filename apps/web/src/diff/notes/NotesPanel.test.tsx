// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotesPanel } from './NotesPanel.tsx';
import type { DiffNote } from './notes-model.ts';

afterEach(cleanup);

const unsent: DiffNote = {
  id: 'n1',
  repo: null,
  path: 'src/app.ts',
  side: 'new',
  from: 43,
  to: 45,
  code: 'a\nb\nc',
  note: 'Group only when two share it.',
  sent: false,
};
const sent: DiffNote = {
  id: 'n2',
  repo: null,
  path: 'src/gone.ts',
  side: 'old',
  from: 7,
  to: 7,
  code: 'old',
  note: 'Keep the old wording.',
  sent: true,
};

function panel(notes: readonly DiffNote[] = [unsent, sent]) {
  const handlers = { onEdit: vi.fn(), onRemove: vi.fn(), onSend: vi.fn() };
  render(<NotesPanel id="notes" notes={notes} {...handlers} />);
  return handlers;
}

describe('NotesPanel', () => {
  it('lists each note with its file, lines and text, whatever the diff still shows', () => {
    panel();
    const rows = within(screen.getByRole('region', { name: 'Notes' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('src/app.ts, lines 43–45');
    expect(rows[0]?.textContent).toContain('Group only when two share it.');
    expect(rows[1]?.textContent).toContain('src/gone.ts, line 7 before the change');
    expect(rows[1]?.textContent).toContain('Keep the old wording.');
  });

  it('marks a note in the message with words and offers Resolve for it, Delete for an unsent one', () => {
    const { onRemove } = panel();
    const [first, second] = screen.getAllByRole('listitem');
    expect(within(first!).queryByText('In message')).toBeNull();
    expect(within(second!).getByText('In message')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete note on src/app.ts, lines 43–45' }));
    expect(onRemove).toHaveBeenLastCalledWith('n1');
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Notes' }));
    expect(screen.getByRole('status').textContent).toBe('Note deleted.');
    fireEvent.click(
      screen.getByRole('button', { name: 'Resolve note on src/gone.ts, line 7 before the change' }),
    );
    expect(onRemove).toHaveBeenLastCalledWith('n2');
    expect(screen.getByRole('status').textContent).toBe('Note resolved.');
  });

  it('adds only the unsent notes to the message and keeps focus in the panel', () => {
    const { onSend } = panel();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 note to message' }));
    expect(onSend).toHaveBeenCalledWith([unsent]);
    expect(screen.getByRole('status').textContent).toBe(
      'Added 1 note to your message. Not sent yet.',
    );
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Notes' }));
  });

  it('counts every unsent note on the button and hides it when all are sent', () => {
    const { rerender } = render(
      <NotesPanel
        id="notes"
        notes={[unsent, { ...sent, sent: false }]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onSend={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Add 2 notes to message' })).toBeTruthy();
    rerender(
      <NotesPanel
        id="notes"
        notes={[{ ...unsent, sent: true }, sent]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onSend={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /to message$/ })).toBeNull();
  });

  it('edits a note in place and returns focus to its Edit button', () => {
    const { onEdit } = panel();
    const name = 'Edit note on src/gone.ts, line 7 before the change';
    fireEvent.click(screen.getByRole('button', { name }));
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'What should change here?',
    });
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('Keep the old wording.');
    fireEvent.change(box, { target: { value: 'Keep the old wording, with a full stop.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(onEdit).toHaveBeenCalledWith('n2', 'Keep the old wording, with a full stop.');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name }));
  });

  it('cancels an edit with Escape without closing what is around it', () => {
    const { onEdit } = panel();
    const name = 'Edit note on src/app.ts, lines 43–45';
    fireEvent.click(screen.getByRole('button', { name }));
    const notPrevented = fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(notPrevented).toBe(false);
    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name }));
  });
});
