import { CAMP_MOVE_LINE } from '@spark-outpost/contracts';

export const CAMP_MOVE_REASON_MAX = 200;
const EMPHASIS_EDGES = /^[*_\s]+|[*_\s]+$/g;

function clipped(text: string): string {
  const trimmed = text.replace(EMPHASIS_EDGES, '').replace(/\s+/g, ' ').trim();
  const plain = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  if (plain.length <= CAMP_MOVE_REASON_MAX) return plain;
  return `${plain.slice(0, CAMP_MOVE_REASON_MAX - 1).trimEnd()}…`;
}

export function campMoveReason(reply: string): string | null {
  let found: string | null = null;
  for (const line of reply.split('\n')) {
    const match = CAMP_MOVE_LINE.exec(line);
    if (match) found = clipped(match[1] ?? '');
  }
  return found;
}
