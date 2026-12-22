// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { findMatches } from './find-model.ts';
import { findRoots, rangeStart, readRoot, rootsAround, spanRange } from './find-text.ts';

afterEach(() => document.body.replaceChildren());

function page(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}

function found(root: Element, query: string): (string | undefined)[] {
  const { text, segments } = readRoot(root);
  return findMatches([{ id: root, text }], query).map((match) =>
    spanRange(segments, match)?.toString(),
  );
}

describe('findRoots', () => {
  it('takes what the user and the agent said, once each and in reading order', () => {
    const roots = findRoots(
      page(`
        <div class="bubble" id="asked"><div class="md">Ship it</div></div>
        <div class="md" id="answer">Shipped</div>
        <button class="reply-option" id="option">Again</button>`),
    );
    expect(roots.map((root) => root.id)).toEqual(['asked', 'answer', 'option']);
  });

  it('leaves out what Spark sent, tool rows, cards and compaction summaries', () => {
    const skipped = ['auto-turn-sent', 'trows', 'appr', 'compact-summary'].map(
      (name) => `<div class="${name}"><div class="md">secret</div></div>`,
    );
    const marked = '<div data-find-skip><div class="bubble">secret</div></div>';
    expect(findRoots(page([...skipped, marked].join('')))).toEqual([]);
  });

  it('names every root around a changed node, so a cached outer root is dropped too', () => {
    const body = page('<div class="bubble"><div class="md"><p>text</p></div></div>');
    const changed = body.querySelector('p')!.firstChild!;
    expect(rootsAround(changed).map((root) => root.className)).toEqual(['md', 'bubble']);
  });
});

describe('text of a root', () => {
  it('matches across inline elements and highlighted code', () => {
    const root = page(
      `<p>Use <b>the ma</b><i>p</i> now</p>
       <pre><code><span class="line"><span>const</span><span> total</span></span>
<span class="line">return</span></code></pre>`,
    );
    expect(found(root, 'the map now')).toEqual(['the map now']);
    expect(found(root, 'const total')).toEqual(['const total']);
    expect(found(root, 'total return')).toEqual(['total\nreturn']);
  });

  it('does not match across paragraphs, cells or a hidden secret', () => {
    const root = page(
      `<p>one</p><p>two</p><table><tbody><tr><td>red</td><td>blue</td></tr></tbody></table>
       <p>pass<span class="hidden-chip">Hidden</span>word</p>`,
    );
    expect(found(root, 'onetwo')).toEqual([]);
    expect(found(root, 'redblue')).toEqual([]);
    expect(found(root, 'password')).toEqual([]);
    expect(found(root, 'hidden')).toEqual([]);
  });

  it('skips code captions, screen reader text and steer status', () => {
    const root = page(
      `<figure><figcaption>ts Copy</figcaption><code>let a</code></figure>
       <span class="sr-only">Copy</span><span class="steer-status">Copy</span>`,
    );
    expect(found(root, 'copy')).toEqual([]);
    expect(found(root, 'let a')).toEqual(['let a']);
  });

  it('reads a line break as a space', () => {
    expect(found(page('<p>first<br>second</p>'), 'first second')).toHaveLength(1);
  });

  it('places a selection by its offset in the text', () => {
    const root = page('<p>map one</p><p>map <b>map</b></p>');
    const { text, segments } = readRoot(root);
    const range = document.createRange();
    range.selectNodeContents(root.querySelector('b')!);
    const third = findMatches([{ id: root, text }], 'map')[2]!;
    expect(rangeStart(segments, range)).toBe(third.start);
    range.setStart(root.querySelector('b')!.firstChild!, 1);
    expect(rangeStart(segments, range)).toBe(third.start + 1);
  });
});
