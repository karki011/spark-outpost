import { flushSync } from 'react-dom';

type Folds = ReadonlyMap<string, HTMLElement>;

export function closedFolds(scroller: Element): Folds {
  const folds = new Map<string, HTMLElement>();
  const controls = '[aria-controls][aria-expanded="false"]';
  for (const control of scroller.querySelectorAll<HTMLElement>(controls)) {
    folds.set(control.getAttribute('aria-controls')!, control);
  }
  return folds;
}

function ancestorsWithin(node: Node, scroller: Element): Element[] {
  const ancestors: Element[] = [];
  let element = node instanceof Element ? node : node.parentElement;
  while (element && element !== scroller) {
    ancestors.push(element);
    element = element.parentElement;
  }
  return ancestors;
}

export function canReveal(root: Element, scroller: Element, folds: Folds): boolean {
  return ancestorsWithin(root, scroller).every(
    (element) => !element.hasAttribute('hidden') || folds.has(element.id),
  );
}

export function openFolds(node: Node, scroller: Element): boolean {
  const folds = closedFolds(scroller);
  const ancestors = ancestorsWithin(node, scroller);
  const details = ancestors.filter(
    (element): element is HTMLDetailsElement =>
      element instanceof HTMLDetailsElement && !element.open,
  );
  const controls = ancestors.flatMap((element) => {
    const control = element.id === '' ? undefined : folds.get(element.id);
    return control ? [control] : [];
  });
  for (const element of details) element.open = true;
  if (controls.length > 0) {
    flushSync(() => {
      for (const control of controls) control.click();
    });
  }
  return details.length + controls.length > 0;
}

function sectionOf(root: Element): Element {
  return root.closest('[data-turn]') ?? root;
}

function boxTest(holds: (box: DOMRect) => boolean): (root: Element) => boolean {
  const sections = new Map<Element, boolean>();
  return (root) => {
    const section = sectionOf(root);
    let near = sections.get(section);
    if (near === undefined) {
      near = holds(section.getBoundingClientRect());
      sections.set(section, near);
    }
    if (!near || root.closest('[hidden], details:not([open])')) return false;
    return section === root || holds(root.getBoundingClientRect());
  };
}

export function readingRoot(scroller: Element, roots: readonly Element[]): Element | null {
  const { top } = scroller.getBoundingClientRect();
  return roots.find(boxTest((box) => box.bottom > top)) ?? null;
}

export function nearViewport(scroller: Element): (root: Element) => boolean {
  const view = scroller.getBoundingClientRect();
  const margin = view.height / 2;
  return boxTest((box) => box.bottom >= view.top - margin && box.top <= view.bottom + margin);
}

function middleOf(start: number, size: number): number {
  return start + size / 2;
}

function within(inner: DOMRect, outer: DOMRect): boolean {
  return (
    inner.top >= outer.top &&
    inner.bottom <= outer.bottom &&
    inner.left >= outer.left &&
    inner.right <= outer.right
  );
}

function scrollInnerBoxes(range: Range, scroller: Element): void {
  for (const element of ancestorsWithin(range.startContainer, scroller)) {
    const scrolls =
      element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight;
    if (!scrolls) continue;
    const box = element.getBoundingClientRect();
    const match = range.getBoundingClientRect();
    if (within(match, box)) continue;
    element.scrollLeft += middleOf(match.left, match.width) - middleOf(box.left, box.width);
    element.scrollTop += middleOf(match.top, match.height) - middleOf(box.top, box.height);
  }
}

export function inView(range: Range, scroller: Element): boolean {
  const match = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return match.top >= view.top && match.bottom <= view.bottom;
}

export function centreRange(root: Element, range: Range, scroller: Element): void {
  root.scrollIntoView({ block: 'center', behavior: 'instant' });
  scrollInnerBoxes(range, scroller);
  const match = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  scroller.scrollTop += middleOf(match.top, match.height) - middleOf(view.top, view.height);
}
