// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canReveal,
  centreRange,
  closedFolds,
  inView,
  nearViewport,
  openFolds,
  readingRoot,
} from './find-reveal.ts';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function page(html: string): HTMLElement {
  document.body.innerHTML = `<div><main>${html}</main></div>`;
  return document.querySelector('main')!;
}

function box(top: number, height: number, left = 0, width = 100): DOMRect {
  return new DOMRect(left, top, width, height);
}

function place(element: Element, rect: DOMRect) {
  element.getBoundingClientRect = () => rect;
}

describe('folds', () => {
  it('reaches a root only when every hidden box around it has a button that opens it', () => {
    const view = page(`
      <button aria-controls="fold" aria-expanded="false"></button>
      <div id="fold" hidden><p id="a"></p><div hidden><p id="b"></p></div></div>
      <p id="c"></p>`);
    const reached = ['a', 'b', 'c'].map((id) =>
      canReveal(view.querySelector(`#${id}`)!, view, closedFolds(view)),
    );
    expect(reached).toEqual([true, false, true]);
  });

  it('opens nested folds and closed details around a node, and reports when nothing was closed', () => {
    const view = page(`
      <button aria-controls="outer" aria-expanded="false"></button>
      <div id="outer" hidden><details><summary>Steps</summary>
        <button aria-controls="inner" aria-expanded="false"></button>
        <div id="inner" hidden><p>text</p></div>
      </details></div>
      <button aria-controls="other" aria-expanded="false"></button>
      <div id="other" hidden></div>`);
    for (const button of view.querySelectorAll('button')) {
      button.addEventListener('click', () => {
        button.setAttribute('aria-expanded', 'true');
        view.querySelector(`#${button.getAttribute('aria-controls')}`)!.removeAttribute('hidden');
      });
    }
    const text = view.querySelector('p')!.firstChild!;
    expect(openFolds(text, view)).toBe(true);
    expect(text.parentElement!.closest('main [hidden], details:not([open])')).toBeNull();
    expect(view.querySelector('#other')!.hasAttribute('hidden')).toBe(true);
    expect(openFolds(text, view)).toBe(false);
  });
});

describe('places', () => {
  function transcript() {
    const view = page(`
      <section data-turn="1"><p id="above"></p></section>
      <section data-turn="2"><p id="cut"></p><p id="near"></p></section>
      <section data-turn="3"><p id="far"></p></section>`);
    const find = (selector: string) => view.querySelector(selector)!;
    place(view, box(100, 400));
    place(find('[data-turn="1"]'), box(-900, 200));
    place(find('[data-turn="2"]'), box(-100, 700));
    place(find('[data-turn="3"]'), box(3000, 100));
    place(find('#cut'), box(-100, 150));
    place(find('#near'), box(300, 300));
    place(find('#far'), box(3000, 100));
    const measured = vi.fn(() => box(-900, 200));
    find('#above').getBoundingClientRect = measured;
    return { view, roots: [...view.querySelectorAll('p')], measured };
  }

  it('starts reading at the first text not scrolled past, without measuring far turns', () => {
    const { view, roots, measured } = transcript();
    expect(readingRoot(view, roots)?.id).toBe('near');
    expect(roots.filter(nearViewport(view)).map((root) => root.id)).toEqual(['cut', 'near']);
    expect(measured).not.toHaveBeenCalled();
  });

  it('centres a match at once and scrolls a code box sideways to it', () => {
    const view = page('<div class="md"><pre>long line</pre></div>');
    const root = view.querySelector('.md')!;
    const code = view.querySelector('pre')!;
    const scrolled = vi.fn();
    root.scrollIntoView = scrolled;
    place(view, box(100, 400));
    place(code, box(600, 40, 0, 200));
    Object.defineProperties(code, { scrollWidth: { value: 900 }, clientWidth: { value: 200 } });
    const range = document.createRange();
    range.selectNodeContents(code);
    range.getBoundingClientRect = () => box(620, 20, 700, 50);
    expect(inView(range, view)).toBe(false);
    centreRange(root, range, view);
    expect(scrolled).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
    expect(code.scrollLeft).toBe(625);
    expect(view.scrollTop).toBe(330);
  });
});
