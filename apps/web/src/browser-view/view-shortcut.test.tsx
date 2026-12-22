// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MAC } from '../ui/shortcuts.ts';
import { viewShortcut } from './view-shortcut.ts';

afterEach(cleanup);

const primary = MAC ? { metaKey: true } : { ctrlKey: true };
const FIND = { ...primary, key: 'f', code: 'KeyF' };
const NEXT = MAC ? { ...primary, key: 'g', code: 'KeyG' } : { key: 'F3', code: 'F3' };
const RELOAD = { ...primary, key: 'r', code: 'KeyR' };

it('leaves find keys to the tab chat they were pressed in, and takes them elsewhere', () => {
  const taken: (string | null)[] = [];
  const { getByLabelText } = render(
    <div onKeyDown={(event) => taken.push(viewShortcut(event))}>
      <input aria-label="Address" />
      <aside className="bv-chat">
        <textarea aria-label="Message" />
      </aside>
    </div>,
  );
  const pressIn = (label: string) => {
    taken.length = 0;
    for (const init of [FIND, NEXT, RELOAD]) {
      getByLabelText(label).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    }
    return [...taken];
  };
  expect(pressIn('Message')).toEqual([null, null, 'reload']);
  expect(pressIn('Address')).toEqual(['find', 'find_next', 'reload']);
});
