// @vitest-environment jsdom
import { useEffect, useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Shortcuts from '../../ui/shortcuts.ts';
import { Markdown } from '../markdown/Markdown.tsx';
import { ChatPaneContext, SINGLE_PANE } from '../split/chat-pane.ts';
import { ImageLightbox } from '../attachments/ImageLightbox.tsx';
import { requestChatFind } from './find-request.ts';
import { useChatFind } from './use-chat-find.ts';
import {
  CHAT,
  Chat,
  FIND_KEY,
  find,
  frames,
  hold,
  installFindStubs,
  next,
  painted,
  press,
  release,
  scrolled,
  search,
  stops,
} from './find-test-chat.tsx';

const system = vi.hoisted(() => ({ mac: false }));
vi.mock('../../ui/shortcuts.ts', async (original) => ({
  ...(await original<typeof Shortcuts>()),
  get MAC() {
    return system.mac;
  },
}));

installFindStubs();

afterEach(() => {
  system.mac = false;
});

const NEXT_KEY = { code: 'F3', key: 'F3' };
const PREVIOUS_KEY = { ...NEXT_KEY, shiftKey: true };
const SELECTION_KEY = { code: 'KeyE', key: 'e', metaKey: true };

const ANSWERS = (
  <>
    <Markdown text="Map one" />
    <Markdown text="Map two, map three" />
  </>
);

describe('finding in a chat', () => {
  it('opens on the shortcut, counts, and steps round every match', async () => {
    render(<Chat>{ANSWERS}</Chat>);
    expect(find().open).toBe(false);
    const event = press(FIND_KEY);
    expect(event.defaultPrevented).toBe(true);
    expect(find()).toMatchObject({ open: true, focusRequest: 1, found: null });

    act(() => find().setText('map'));
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 3 });
    expect(painted.get('spark-find')?.size).toBe(2);
    expect(hold).toHaveBeenLastCalledWith(true);
    expect(release).toHaveBeenCalled();
    expect(await stops()).toHaveLength(3);

    act(() => find().step(-1));
    await frames();
    expect(find().found?.active).toBe(3);
  });

  it('keeps the text on close, clears the paint and lets the chat follow again', async () => {
    render(<Chat>{ANSWERS}</Chat>);
    await search('map');
    act(() => find().close());
    expect(find()).toMatchObject({ open: false, text: 'map', found: null });
    expect(painted.size).toBe(0);
    expect(hold).toHaveBeenLastCalledWith(false);

    expect(press(NEXT_KEY).defaultPrevented).toBe(true);
    await frames();
    expect(find()).toMatchObject({ open: true, focusRequest: 1, found: { active: 2, matches: 3 } });
    press(PREVIOUS_KEY);
    await frames();
    expect(find().found?.active).toBe(1);
  });

  it('lets the chat follow again once the text is cleared, even before the search ran', async () => {
    render(<Chat>{ANSWERS}</Chat>);
    await search('map');
    expect(hold).toHaveBeenLastCalledWith(true);
    act(() => find().setText(''));
    await frames();
    expect(find().open).toBe(true);
    expect(hold).toHaveBeenLastCalledWith(false);

    act(() => find().setText('map'));
    act(() => find().setText(' '));
    await frames();
    expect(hold).toHaveBeenLastCalledWith(false);
  });

  it('scrolls once for text typed within one frame, and still takes every step', async () => {
    render(<Chat>{ANSWERS}</Chat>);
    await search('m');
    scrolled.mockClear();
    release.mockClear();
    for (const text of ['map t', 'map tw', 'map two']) act(() => find().setText(text));
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 1 });
    expect(release).toHaveBeenCalledOnce();

    act(() => find().setText('map'));
    act(() => find().step(1));
    act(() => find().step(1));
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 3 });
  });

  it('reopens on the last text without moving the reader until a step', async () => {
    render(<Chat>{ANSWERS}</Chat>);
    await search('map');
    act(() => find().close());
    scrolled.mockClear();
    press(FIND_KEY);
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 3 });
    expect(scrolled).not.toHaveBeenCalled();
    await next();
    expect(find().found?.active).toBe(1);
    expect(scrolled).toHaveBeenCalled();
  });

  it('counts streamed text without scrolling and stays on the same match', async () => {
    const view = render(
      <Chat>
        <Markdown text="Map one" streaming />
      </Chat>,
    );
    await search('map');
    scrolled.mockClear();
    view.rerender(
      <Chat>
        <Markdown text="Map one and a map" streaming />
      </Chat>,
    );
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 2 });
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('shows the bar before it asks for the folded text, and keeps that while the text is empty', async () => {
    const drawn: { open: boolean; finding: boolean }[] = [];
    function Watched() {
      const scroller = useRef<HTMLDivElement>(null);
      const state = useChatFind({ conversationId: CHAT, scroller, release, hold, enabled: true });
      const { open, finding, text } = state;
      useEffect(() => {
        drawn.push({ open, finding });
      }, [open, finding, text]);
      return (
        <div ref={scroller}>
          <input value={text} onChange={(event) => state.setText(event.target.value)} />
        </div>
      );
    }
    const { getByRole } = render(<Watched />);
    press(FIND_KEY);
    await frames();
    expect(drawn).toEqual([
      { open: false, finding: false },
      { open: true, finding: false },
      { open: true, finding: true },
    ]);
    const field = getByRole('textbox');
    fireEvent.change(field, { target: { value: 'm' } });
    fireEvent.change(field, { target: { value: '' } });
    await frames();
    expect(drawn.slice(2).every(({ finding }) => finding)).toBe(true);
  });

  it('says it is still searching while older turns mount, and does not move when they do', async () => {
    const older = (mounted: boolean) => (
      <Chat>
        <section data-turn="old" data-deferred={mounted ? undefined : ''}>
          {mounted && <Markdown text="old map" />}
        </section>
        <Markdown text="new map" />
      </Chat>
    );
    const view = render(older(false));
    await search('map');
    expect(find()).toMatchObject({ searching: true, found: { active: 1, matches: 1 } });
    scrolled.mockClear();
    view.rerender(older(true));
    await frames();
    expect(find()).toMatchObject({ searching: false, found: { active: 2, matches: 2 } });
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('goes to the first match once the turn that holds it has loaded', async () => {
    const old = (mounted: boolean) => (
      <Chat>
        <section data-turn="old" data-deferred={mounted ? undefined : ''}>
          {mounted && <Markdown text="the amber invoice" />}
        </section>
        <section data-turn="new">
          <Markdown text="nothing here" />
        </section>
      </Chat>
    );
    const { rerender } = render(old(false));
    await search('amber');
    expect(find().searching).toBe(true);
    expect(scrolled).not.toHaveBeenCalled();
    rerender(old(true));
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 1 });
    expect(scrolled).toHaveBeenCalled();
  });

  it('visits a match that only appeared later on the first step', async () => {
    const view = render(
      <Chat>
        <Markdown text="nothing" />
      </Chat>,
    );
    await search('map');
    expect(find().found).toEqual({ active: 0, matches: 0 });
    view.rerender(<Chat>{ANSWERS}</Chat>);
    await frames();
    expect(find().found).toEqual({ active: 1, matches: 3 });
    await next();
    expect(find().found?.active).toBe(1);
  });

  it('starts empty in another chat', async () => {
    const view = render(<Chat>{ANSWERS}</Chat>);
    await search('map');
    view.rerender(<Chat conversationId="other">{ANSWERS}</Chat>);
    await frames();
    expect(find()).toMatchObject({ open: false, text: '', focusRequest: 0 });
    expect(painted.size).toBe(0);
  });

  it('opens from the menu of its own chat only', () => {
    render(<Chat>{ANSWERS}</Chat>);
    act(() => requestChatFind('other'));
    expect(find().open).toBe(false);
    act(() => requestChatFind(CHAT));
    expect(find()).toMatchObject({ open: true, focusRequest: 1 });
  });
});

describe('use selection for find', () => {
  it('finds the selected occurrence without asking for focus', async () => {
    system.mac = true;
    const { container } = render(<Chat>{ANSWERS}</Chat>);
    const second = container.querySelectorAll('.md')[1]!.querySelector('p')!.firstChild!;
    getSelection()!.setBaseAndExtent(second, 9, second, 12);
    expect(press(SELECTION_KEY).defaultPrevented).toBe(true);
    await frames();
    expect(find()).toMatchObject({
      open: true,
      text: 'map',
      focusRequest: 0,
      found: { active: 3, matches: 3 },
    });
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('prefers the selection of a focused field, and ignores an empty one', () => {
    system.mac = true;
    const { getByRole } = render(
      <Chat>
        <textarea defaultValue="one two" />
      </Chat>,
    );
    getSelection()!.removeAllRanges();
    const field = getByRole('textbox') as HTMLTextAreaElement;
    field.focus();
    field.setSelectionRange(0, 0);
    expect(press(SELECTION_KEY, field).defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
    field.setSelectionRange(4, 7);
    press(SELECTION_KEY, field);
    expect(find()).toMatchObject({ open: true, text: 'two' });
  });
});

describe('keys that are not for this chat', () => {
  it('ignores an event something else already took', () => {
    render(<Chat>{ANSWERS}</Chat>);
    const event = new KeyboardEvent('keydown', { ...FIND_KEY, bubbles: true, cancelable: true });
    event.preventDefault();
    act(() => {
      document.body.dispatchEvent(event);
    });
    expect(find().open).toBe(false);
  });

  it('leaves the browser its own find next while there is nothing to find', () => {
    render(<Chat>{ANSWERS}</Chat>);
    expect(press(NEXT_KEY).defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
    press(FIND_KEY);
    expect(press(NEXT_KEY).defaultPrevented).toBe(true);
    expect(find().focusRequest).toBe(2);
  });

  it.each([
    ['a hidden chat', { hidden: true }],
    ['a chat with nothing to search', { enabled: false }],
  ])('ignores %s', (_, props) => {
    render(<Chat {...props}>{ANSWERS}</Chat>);
    expect(press(FIND_KEY).defaultPrevented).toBe(false);
    act(() => requestChatFind(CHAT));
    expect(find().open).toBe(false);
  });

  it('ignores a chat covered by an agent chat, and answers again once that closes', () => {
    const covered = (agent: boolean) => (
      <main className="main">
        <Chat>{ANSWERS}</Chat>
        {agent && <section className="agent-conversation" />}
      </main>
    );
    const view = render(covered(true));
    expect(press(FIND_KEY).defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
    view.rerender(covered(false));
    expect(press(FIND_KEY).defaultPrevented).toBe(true);
    expect(find().open).toBe(true);
  });

  it('ignores keys behind an open dialog and keys typed in a shell', () => {
    const { getByTestId, rerender } = render(
      <Chat>
        <div role="dialog" aria-modal="true" />
      </Chat>,
    );
    expect(press(FIND_KEY).defaultPrevented).toBe(false);
    rerender(
      <Chat>
        <div className="xterm">
          <textarea data-testid="shell" />
        </div>
      </Chat>,
    );
    expect(press(FIND_KEY, getByTestId('shell')).defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
  });

  it('ignores keys behind an open image', () => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    render(
      <Chat>
        {ANSWERS}
        <ImageLightbox name="shot.png" src="/shot.png" onClose={() => undefined} />
      </Chat>,
    );
    expect(press(FIND_KEY).defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
  });

  it('acts and paints only in the focused pane', async () => {
    const pane = (focused: boolean) => (
      <ChatPaneContext value={{ ...SINGLE_PANE, split: true, focused }}>
        <Chat>{ANSWERS}</Chat>
      </ChatPaneContext>
    );
    const view = render(pane(false));
    expect(press(FIND_KEY).defaultPrevented).toBe(false);
    view.rerender(pane(true));
    await search('map');
    expect(painted.size).toBe(2);
    view.rerender(pane(false));
    await frames();
    expect(painted.size).toBe(0);
    expect(find()).toMatchObject({ open: true, found: { active: 1, matches: 3 } });
    view.rerender(pane(true));
    await frames();
    expect(painted.size).toBe(2);
  });
});
