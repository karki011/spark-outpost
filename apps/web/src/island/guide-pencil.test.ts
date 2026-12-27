import { expect, it } from 'vitest';
import { guideInk } from '@spark-outpost/contracts';
import { pencilPoint, pencilStroke } from './guide-pencil.ts';

it('keeps a captured pointer inside the drawing while dragging outside', () => {
  const bounds = { left: 20, top: 30, width: 400, height: 120 };
  expect(pencilPoint(120, 90, bounds)).toEqual([0.25, 0.5]);
  expect(pencilPoint(-1, 294, bounds)).toEqual([0, 1]);
});

it('keeps both ends of a long stroke within the native point budget', () => {
  const path = Array.from({ length: 300 }, (_, i) => [i / 299, 1 - i / 299]);
  const reduced = pencilStroke(path);
  expect(reduced[0]).toEqual(path[0]);
  expect(reduced.at(-1)).toEqual(path.at(-1));
  expect(guideInk({ style: 'pencil', strokes: [reduced] })).not.toBeNull();
});
