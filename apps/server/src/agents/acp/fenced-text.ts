const FENCE_OPEN = /^(`{3,})[a-z]*\n/;

export function fenceBody(text: string, closerOnOwnLine = false): string | null {
  const open = FENCE_OPEN.exec(text);
  if (!open) return null;
  const opening = open[0];
  const fence = open[1] ?? '';
  const bodyEnd = text.length - fence.length;
  if (bodyEnd < opening.length || !text.endsWith(fence)) return null;
  const body = text.slice(opening.length, bodyEnd);
  if (body.endsWith('`')) return null;
  if (body.endsWith('\n')) return body.slice(0, -1);
  return closerOnOwnLine ? null : body;
}
