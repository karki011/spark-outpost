import { anchorIndex, outsideFence, type TextAnchor } from '../../browser/shot-order.ts';
import type { StepView } from '../run-projection.ts';
import type { SteerMark } from './turn-rows.ts';

const SENTENCE_END = /[.!?:]\s*$/;

export function placeAt(text: string, anchor: Parameters<typeof anchorIndex>[1]): number {
  return outsideFence(text, anchorIndex(text, anchor) ?? text.length);
}

export function stepAt(text: string, step: StepView): number {
  if (step.textOffset === undefined) return 0;
  return rowAt(text, {
    textOffset: step.textOffset,
    textBefore: step.textBefore ?? null,
    textHeld: step.textHeld ?? null,
  });
}

function paragraphEnd(text: string, at: number): number {
  if (at === 0 || at >= text.length || text[at - 1] === '\n') return at;
  const end = text.indexOf('\n\n', at);
  return outsideFence(text, end === -1 ? text.length : end);
}

export function sentenceSafe(text: string, at: number): number {
  return SENTENCE_END.test(text.slice(0, at)) ? at : paragraphEnd(text, at);
}

function atParagraphEnd(text: string, at: number): boolean {
  return at > 0 && (at >= text.length || text.startsWith('\n\n', at));
}

function shownAt(text: string, anchor: TextAnchor): number {
  const held = anchor.textHeld ?? 0;
  if (held === 0 || anchor.textOffset === null) return placeAt(text, anchor);
  const shown = placeAt(text, { ...anchor, textOffset: anchor.textOffset - held, textHeld: 0 });
  return atParagraphEnd(text, shown) ? shown : placeAt(text, anchor);
}

export function rowAt(text: string, anchor: TextAnchor): number {
  const at = placeAt(text, anchor);
  const whole = at === 0 || atParagraphEnd(text, at) || SENTENCE_END.test(text.slice(0, at));
  return whole ? at : shownAt(text, anchor);
}

export function steerPlace(text: string, steer: SteerMark): { at: number; wroteAfter: boolean } {
  if (!steer.anchor) return { at: text.length, wroteAfter: false };
  const anchor = shownAt(text, steer.anchor);
  const at = paragraphEnd(text, anchor);
  return { at, wroteAfter: text.slice(anchor, at).trim() !== '' };
}
