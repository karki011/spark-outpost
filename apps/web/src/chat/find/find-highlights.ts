import { paintHighlight } from '../quotes/highlight.ts';

const FIND_HIGHLIGHT = 'spark-find';
const CURRENT_HIGHLIGHT = 'spark-find-current';

export interface FindHighlights {
  paint(others: readonly Range[], current: Range | null): void;
  clear(): void;
}

export function createFindHighlights(): FindHighlights {
  let clearOthers: () => void = () => undefined;
  let clearCurrent: () => void = () => undefined;
  return {
    paint(others, current) {
      clearOthers = paintHighlight(FIND_HIGHLIGHT, others);
      clearCurrent = paintHighlight(CURRENT_HIGHLIGHT, current ? [current] : []);
    },
    clear() {
      clearOthers();
      clearCurrent();
    },
  };
}
