import { utf8Length } from './projects.ts';

export function guideTarget(question: string) {
  if (question.length > 155 || /\p{C}/u.test(question)) return null;
  const match =
    /^(?:(?:can|could|would) you )?(?:please )?(?:point (?:me )?to|show me|where is|where['’]s|highlight|find) (?:the )?(.{1,80}?) (?:button|checkbox|control|switch)(?: (?:on (?:my |the )?screen|in this window))?[?.!]*$/i.exec(
      question.trim(),
    );
  const label = match?.[1]?.trim();
  return label && utf8Length(label) <= 128 ? label : null;
}
export const guideFollowUp = (text: string) =>
  /^(?:(?:can|could|would) you )?(?:please )?(?:(?:press|click|tap) (?:it|that|that one)(?: for me)?|do (?:it|that) for me)[.!?]*$/i.test(
    text.trim(),
  );

export function guideInk(input: object) {
  const { style, caption, strokes } = input as Record<string, unknown>;
  if (style === undefined && caption === undefined && strokes === undefined) return {};
  if (style !== 'circle' && style !== 'arrow' && style !== 'spotlight' && style !== 'pencil')
    return null;
  if (
    caption !== undefined &&
    (typeof caption !== 'string' || caption.length > 120 || /\p{C}/u.test(caption))
  )
    return null;
  if (
    strokes !== undefined &&
    (!Array.isArray(strokes) ||
      strokes.length > 8 ||
      !strokes.every(
        (path) =>
          Array.isArray(path) &&
          path.length > 0 &&
          path.length <= 64 &&
          path.every(
            (point) =>
              Array.isArray(point) &&
              point.length === 2 &&
              point.every((n) => typeof n === 'number' && n >= 0 && n <= 1),
          ),
      ))
  )
    return null;
  return { style, caption, strokes };
}
