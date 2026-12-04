import { describe, expect, it } from 'vitest';
import { viewMenuItems } from './view-menu.ts';

const none = { selectionText: '', isEditable: false, linkURL: '' };
const history = { canGoBack: true, canGoForward: false };
const steps = [
  { kind: 'step', label: 'Back', action: 'back', enabled: true },
  { kind: 'step', label: 'Forward', action: 'forward', enabled: false },
  { kind: 'step', label: 'Reload', action: 'reload', enabled: true },
];

describe('the Browser view page menu', () => {
  it('offers a web link in a new tab and its copy', () => {
    expect(viewMenuItems({ ...none, linkURL: 'https://example.com/a' }, history)).toEqual([
      { kind: 'open_link', label: 'Open link in new tab', url: 'https://example.com/a' },
      { kind: 'peek_link', label: 'Open link in Peek', url: 'https://example.com/a' },
      { kind: 'split_link', label: 'Open link in split view', url: 'https://example.com/a' },
      { kind: 'link_chat', label: 'Open link in new chat', url: 'https://example.com/a' },
      { kind: 'copy_link', label: 'Copy link', url: 'https://example.com/a' },
    ]);
  });

  it('offers Back, Forward and Reload on the page itself', () => {
    expect(viewMenuItems(none, history)).toEqual(steps);
  });

  it('offers only the page items for a link that is not a web address', () => {
    for (const linkURL of ['javascript:alert(1)', 'file:///etc/hosts', 'https://u:p@example.com']) {
      expect(viewMenuItems({ ...none, linkURL }, history)).toEqual(steps);
    }
  });

  it('offers a new chat and Copy for selected page text, never in a field', () => {
    expect(viewMenuItems({ ...none, selectionText: 'hello' }, history)).toEqual([
      { kind: 'selection_chat', label: 'New chat with this', text: 'hello' },
      { kind: 'copy', label: 'Copy' },
    ]);
    expect(
      viewMenuItems({ ...none, selectionText: 'key=AKIAABCDEFGHIJKLMNOP' }, history)[0],
    ).toEqual({
      kind: 'selection_chat',
      label: 'New chat with this',
      text: expect.not.stringContaining('AKIAABCDEFGHIJKLMNOP'),
    });
    expect(
      viewMenuItems({ ...none, selectionText: 'hello', isEditable: true }, history).map((item) =>
        'label' in item ? item.label : item.kind,
      ),
    ).toEqual(['Cut', 'Copy', 'Paste', 'Select all']);
    expect(
      viewMenuItems({ ...none, selectionText: 'hello', linkURL: 'https://example.com' }, history),
    ).toEqual([
      { kind: 'open_link', label: 'Open link in new tab', url: 'https://example.com' },
      { kind: 'peek_link', label: 'Open link in Peek', url: 'https://example.com' },
      { kind: 'split_link', label: 'Open link in split view', url: 'https://example.com' },
      { kind: 'link_chat', label: 'Open link in new chat', url: 'https://example.com' },
      { kind: 'copy_link', label: 'Copy link', url: 'https://example.com' },
      { kind: 'separator' },
      { kind: 'selection_chat', label: 'New chat with this', text: 'hello' },
      { kind: 'copy', label: 'Copy' },
    ]);
  });
});
