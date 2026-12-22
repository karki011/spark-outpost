import { describe, expect, it } from 'vitest';
import { takesFind } from './find-target.ts';

const window = ({ destroyed = false, focused = true, devTools = false } = {}) => ({
  isDestroyed: () => destroyed,
  isFocused: () => focused,
  webContents: { isDevToolsFocused: () => devTools },
});

describe('Edit > Find in the main window', () => {
  it('acts while the window has the focus', () => {
    expect(takesFind(window())).toBe(true);
  });

  it('leaves the chat alone while another window or the developer tools have the focus', () => {
    expect(takesFind(window({ focused: false }))).toBe(false);
    expect(takesFind(window({ devTools: true }))).toBe(false);
  });

  it('does nothing without a window', () => {
    expect(takesFind(null)).toBe(false);
    expect(takesFind(window({ destroyed: true }))).toBe(false);
  });
});
