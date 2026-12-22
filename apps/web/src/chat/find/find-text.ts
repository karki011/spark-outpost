import { FIND_BREAK, indexFindText, type FindSpan, type FindText } from './find-model.ts';

const ROOTS = '.bubble, .md, .reply-option';
const SKIPPED_ROOTS = '.auto-turn-sent, .trows, .appr, .compact-summary, [data-find-skip]';
const SKIPPED_TEXT = 'figcaption, .sr-only, .hidden-chip, .steer-status, svg';
const BREAKING_SKIP = 'figcaption, .hidden-chip, .steer-status';
const BLOCKS = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION DD DETAILS DIV DL DT FIGURE FOOTER H1 H2 H3 H4 H5 H6 ' +
    'HEADER HR LI OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL'
  ).split(' '),
);

export interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

export interface RootText {
  text: FindText;
  segments: readonly TextSegment[];
}

export function findRoots(scroller: Element): Element[] {
  return [...scroller.querySelectorAll(ROOTS)].filter(
    (root) => !root.closest(SKIPPED_ROOTS) && !root.parentElement?.closest(ROOTS),
  );
}

export function rootsAround(node: Node): Element[] {
  const roots: Element[] = [];
  const element = node instanceof Element ? node : node.parentElement;
  let root = element?.closest(ROOTS);
  while (root) {
    roots.push(root);
    root = root.parentElement?.closest(ROOTS);
  }
  return roots;
}

export function readRoot(root: Element): RootText {
  const pieces: string[] = [];
  const segments: TextSegment[] = [];
  let length = 0;
  const add = (piece: string) => {
    pieces.push(piece);
    length += piece.length;
  };
  const breakText = () => {
    if (length > 0 && pieces.at(-1) !== FIND_BREAK) add(FIND_BREAK);
  };
  const read = (parent: Node) => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        if (node.data === '') continue;
        const start = length;
        add(node.data);
        segments.push({ node, start, end: length });
      } else if (node instanceof Element) {
        readElement(node);
      }
    }
  };
  const readElement = (element: Element) => {
    if (element.matches(SKIPPED_TEXT)) {
      if (element.matches(BREAKING_SKIP)) breakText();
      return;
    }
    if (element.tagName === 'BR') {
      add('\n');
      return;
    }
    const block = BLOCKS.has(element.tagName);
    if (block) breakText();
    read(element);
    if (block) breakText();
  };
  read(root);
  return { text: indexFindText(pieces.join('')), segments };
}

function segmentEndingAfter(
  segments: readonly TextSegment[],
  offset: number,
): TextSegment | undefined {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (segments[middle]!.end > offset) high = middle;
    else low = middle + 1;
  }
  return segments[low];
}

export function spanRange(segments: readonly TextSegment[], span: FindSpan): Range | null {
  const first = segmentEndingAfter(segments, span.start);
  const last = segmentEndingAfter(segments, span.end - 1);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, Math.max(0, span.start - first.start));
  range.setEnd(last.node, Math.max(0, span.end - last.start));
  return range;
}

export function rangeStart(segments: readonly TextSegment[], range: Range): number | null {
  for (const { node, start, end } of segments) {
    if (node === range.startContainer) return start + range.startOffset;
    if (range.comparePoint(node, 0) >= 0) return start;
    if (range.comparePoint(node, node.length) >= 0) return end;
  }
  return null;
}
