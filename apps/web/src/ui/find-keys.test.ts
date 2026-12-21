import { describe, expect, it } from 'vitest';
import { FIND_COMMANDS } from '@spark-outpost/contracts';
import { findCommandOf, findKeyInit } from './find-keys.ts';

const press = (code: string, held: Partial<KeyboardEventInit> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  ...held,
});

describe('find keys', () => {
  it("uses Apple's shortcuts on a Mac", () => {
    const meta = { metaKey: true };
    expect(findCommandOf(press('KeyF', meta), true)).toBe('find');
    expect(findCommandOf(press('KeyG', meta), true)).toBe('find-next');
    expect(findCommandOf(press('KeyG', { ...meta, shiftKey: true }), true)).toBe('find-previous');
    expect(findCommandOf(press('KeyE', meta), true)).toBe('find-selection');
  });

  it('uses Ctrl+F and F3 elsewhere and leaves the other Ctrl keys alone', () => {
    const ctrl = { ctrlKey: true };
    expect(findCommandOf(press('KeyF', ctrl), false)).toBe('find');
    expect(findCommandOf(press('F3'), false)).toBe('find-next');
    expect(findCommandOf(press('F3', { shiftKey: true }), false)).toBe('find-previous');
    expect(findCommandOf(press('KeyE', ctrl), false)).toBeNull();
    expect(findCommandOf(press('KeyG', ctrl), false)).toBeNull();
  });

  it('ignores Terminal focus, Control keys on a Mac and text being composed', () => {
    expect(findCommandOf(press('KeyF', { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(findCommandOf(press('KeyF', { ctrlKey: true }), true)).toBeNull();
    expect(findCommandOf(press('KeyF', { metaKey: true, isComposing: true }), true)).toBeNull();
  });

  it('gives a menu command the keys that mean the same command', () => {
    for (const command of FIND_COMMANDS) {
      expect(findCommandOf(press('', findKeyInit(command, true)!), true)).toBe(command);
      const init = findKeyInit(command, false);
      if (init) expect(findCommandOf(press('', init), false)).toBe(command);
      else expect(command).toBe('find-selection');
    }
  });
});
