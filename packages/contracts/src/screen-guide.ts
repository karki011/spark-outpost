export function guideTarget(question: string) {
  if (question.length > 155 || /\p{C}/u.test(question)) return null;
  const match =
    /^(?:(?:can|could|would) you )?(?:please )?(?:point (?:me )?to|show me|where is|where['’]s|highlight|find) (?:the )?(.{1,80}?) (?:button|checkbox|control|switch)(?: (?:on (?:my |the )?screen|in this window))?[?.!]*$/i.exec(
      question.trim(),
    );
  const label = match?.[1]?.trim();
  return label && new TextEncoder().encode(label).length <= 128 ? label : null;
}
export const guideFollowUp = (text: string) =>
  /^(?:(?:can|could|would) you )?(?:please )?(?:press|click|tap) (?:it|that|that one)(?: for me)?[.!?]*$/i.test(
    text.trim(),
  );
