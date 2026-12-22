import { describe, expect, it } from 'vitest';
import { BROWSER_FIND_MAX } from './browser.ts';
import {
  browserShortcut,
  browserShortcutEventSchema,
  shortcutTabIndex,
  type ShortcutChord,
} from './browser-keys.ts';
import { browserViewShortcutEventSchema } from './browser-view.ts';

const chord = (code: string, change: Partial<ShortcutChord> = {}): ShortcutChord => ({
  code,
  meta: true,
  ctrl: false,
  shift: false,
  alt: false,
  composing: false,
  ...change,
});

describe('Browser pane shortcuts', () => {
  it.each([
    ['KeyC', true, 'copy_url'],
    ['KeyT', false, 'new_tab'],
    ['KeyW', false, 'close_tab'],
    ['KeyT', true, 'reopen_tab'],
    ['KeyL', false, 'focus_address'],
    ['KeyR', false, 'reload'],
    ['KeyR', true, 'hard_reload'],
    ['BracketLeft', false, 'back'],
    ['BracketRight', false, 'forward'],
    ['Digit1', false, 'tab_1'],
    ['Digit8', false, 'tab_8'],
    ['Digit9', false, 'last_tab'],
    ['KeyF', false, 'find'],
    ['KeyG', false, 'find_next'],
    ['KeyG', true, 'find_previous'],
    ['KeyE', false, 'find_selection'],
  ] as const)('maps ⌘ %s (shift %s) to %s on a Mac', (code, shift, expected) => {
    expect(browserShortcut(chord(code, { shift }), true)).toBe(expected);
  });

  it('steps with F3 off the Mac, and leaves Control G and Control E alone there', () => {
    const f3 = chord('F3', { meta: false });
    expect(browserShortcut(f3, false)).toBe('find_next');
    expect(browserShortcut({ ...f3, shift: true }, false)).toBe('find_previous');
    expect(browserShortcut(f3, true)).toBeNull();
    for (const held of ['ctrl', 'alt', 'meta'] as const) {
      expect(browserShortcut({ ...f3, [held]: true }, false), held).toBeNull();
    }
    for (const code of ['KeyG', 'KeyE']) {
      expect(browserShortcut(chord(code, { meta: false, ctrl: true }), false), code).toBeNull();
    }
    expect(browserShortcut(chord('KeyE', { shift: true }), true)).toBeNull();
  });

  it('carries the text to find with a shortcut from a page, up to the find limit', () => {
    const chat = { chatId: '11111111-2222-4333-8444-555555555555', shortcut: 'find_selection' };
    const view = { profile: 'work', shortcut: 'find_selection' };
    for (const [schema, event] of [
      [browserShortcutEventSchema, chat],
      [browserViewShortcutEventSchema, view],
    ] as const) {
      expect(schema.parse({ ...event, text: 'camp' })).toEqual({ ...event, text: 'camp' });
      expect(schema.safeParse(event).success).toBe(true);
      const long = 'a'.repeat(BROWSER_FIND_MAX + 1);
      expect(schema.safeParse({ ...event, text: long }).success).toBe(false);
    }
  });

  it('switches tabs with Control Tab and Control Shift Tab', () => {
    const ctrlTab = chord('Tab', { meta: false, ctrl: true });
    expect(browserShortcut(ctrlTab, true)).toBe('next_tab');
    expect(browserShortcut({ ...ctrlTab, shift: true }, true)).toBe('previous_tab');
    expect(browserShortcut({ ...ctrlTab, shift: true }, false)).toBe('previous_tab');
    expect(browserShortcut(chord('Tab'), true)).toBeNull();
  });

  it('leaves copy, cut, paste, select all and undo to the page or field', () => {
    for (const code of ['KeyC', 'KeyX', 'KeyV', 'KeyA', 'KeyZ']) {
      expect(browserShortcut(chord(code), true), code).toBeNull();
    }
  });

  it('ignores keys while an input method is composing', () => {
    expect(browserShortcut(chord('KeyT', { composing: true }), true)).toBeNull();
    expect(
      browserShortcut(chord('Tab', { meta: false, ctrl: true, composing: true }), true),
    ).toBeNull();
  });

  it('needs exactly the primary modifier', () => {
    expect(browserShortcut(chord('KeyT', { meta: false }), true)).toBeNull();
    expect(browserShortcut(chord('KeyT', { alt: true }), true)).toBeNull();
    expect(browserShortcut(chord('KeyT', { ctrl: true }), true)).toBeNull();
    expect(browserShortcut(chord('KeyF', { shift: true }), true)).toBeNull();
    expect(browserShortcut(chord('KeyT', { meta: false, ctrl: true }), false)).toBe('new_tab');
    expect(browserShortcut(chord('KeyT'), false)).toBeNull();
  });

  it('asks Spark with Option-Command-A and nothing else on A', () => {
    expect(browserShortcut(chord('KeyA', { alt: true }), true)).toBe('ask_spark');
    expect(browserShortcut(chord('KeyA', { alt: true, ctrl: true, meta: false }), false)).toBe(
      'ask_spark',
    );
    expect(browserShortcut(chord('KeyA', { alt: true, shift: true }), true)).toBeNull();
    expect(browserShortcut(chord('KeyA', { alt: true, meta: false }), true)).toBeNull();
  });

  it('picks the tab a shortcut goes to', () => {
    expect(shortcutTabIndex('tab_1', 2, 4)).toBe(0);
    expect(shortcutTabIndex('tab_5', 0, 4)).toBeNull();
    expect(shortcutTabIndex('last_tab', 0, 4)).toBe(3);
    expect(shortcutTabIndex('next_tab', 3, 4)).toBe(0);
    expect(shortcutTabIndex('previous_tab', 0, 4)).toBe(3);
    expect(shortcutTabIndex('next_tab', 0, 0)).toBeNull();
    expect(shortcutTabIndex('reload', 0, 4)).toBeNull();
  });
});
