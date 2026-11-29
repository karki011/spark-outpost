// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPreview } from '../approvals/CommandPreview.tsx';
import { Markdown } from '../markdown/Markdown.tsx';
import { HiddenText } from './HiddenChip.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const COMMAND = 'curl -i http://127.0.0.1:18000 -H "x-api-key: [redacted:secret_value]"';
const REPLY = [
  'The key is [redacted:secret_value] and `TOKEN=[redacted:env]` is set.',
  '',
  '```bash',
  COMMAND,
  '```',
].join('\n');

function chips(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.hidden-chip')];
}

describe('Hidden chip', () => {
  it('replaces each marker in prose, inline code and a code block, and leaves other text alone', () => {
    const { container } = render(<Markdown text={REPLY} />);
    const found = chips(container);
    expect(found.map((chip) => chip.dataset.hidden)).toEqual([
      'secret_value',
      'env',
      'secret_value',
    ]);
    expect(found.map((chip) => chip.closest('p, pre')?.tagName)).toEqual(['P', 'P', 'PRE']);
    expect(found[1]!.closest('code')?.textContent).toContain('TOKEN=');
    for (const chip of found) {
      expect(chip.querySelector('.hidden-chip-word')?.textContent).toBe('Hidden');
      expect(chip.querySelector('svg')).toBeTruthy();
    }
    expect(container.querySelector('pre')?.textContent).toContain('curl -i http://127.0.0.1:18000');
  });

  it('does the same in a typed message, where HTML is off', () => {
    const { container } = render(<Markdown text="see [redacted:url_password] here" typed />);
    expect(chips(container).map((chip) => chip.dataset.hidden)).toEqual(['url_password']);
  });

  it('says why on keyboard focus and by name for a screen reader', () => {
    vi.useFakeTimers();
    render(<HiddenText text="x [redacted:secret_value] y [redacted:made_up]" />);
    const [known, unknown] = screen.getAllByRole('note');
    expect(known!.tabIndex).toBe(0);
    expect(known!.getAttribute('aria-label')).toBe(
      "Hidden. Spark hid a value from one of this project's secret files, such as .env. It is never saved or shown.",
    );
    expect(unknown!.getAttribute('aria-label')).toBe(
      'Hidden. Spark hid text that looks like a secret. It is never saved or shown.',
    );
    fireEvent.click(known!);
    expect(screen.getByRole('tooltip').textContent).toBe(
      "Spark hid a value from one of this project's secret files, such as .env. It is never saved or shown.",
    );
    fireEvent.pointerLeave(known!);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerEnter(unknown!, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByRole('tooltip').textContent).toContain('looks like a secret');
  });

  it('is not a tab stop inside a row that is itself a button', () => {
    render(
      <button type="button">
        <HiddenText text="Ran [redacted:env]" inert />
      </button>,
    );
    const chip = screen.getByRole('note');
    expect(chip.hasAttribute('tabindex')).toBe(false);
    expect(chip.title).toContain('whose name looks like a key or password');
  });

  it('keeps the marker in the text a selection copies', () => {
    const { container } = render(<CommandPreview command={COMMAND} />);
    expect(chips(container)).toHaveLength(1);
    expect(container.querySelector('pre')?.textContent).toBe(
      COMMAND.replace('[redacted:secret_value]', 'Hidden[redacted:secret_value]'),
    );
  });

  it('copies the original marker text from a code block, never the word Hidden', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<Markdown text={REPLY} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(COMMAND);
  });
});
