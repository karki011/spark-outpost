import { z } from 'zod';

export const CAMP_MOVE_LINE = /^[\s>*_#-]*move (?:this chat )?to a camp\??[*_]*\s*:[*_]*\s*(.*)$/i;

export function withoutCampMoveLine(text: string): string {
  return text
    .split('\n')
    .filter((line) => !CAMP_MOVE_LINE.test(line))
    .join('\n');
}

export const CAMP_MOVE_KINDS = ['move', 'undo'] as const;
export const campMoveKindSchema = z.enum(CAMP_MOVE_KINDS);
export type CampMoveKind = z.infer<typeof campMoveKindSchema>;

export const campMoveOfferSchema = z.object({
  runId: z.uuid(),
  reason: z.string().max(200),
  suggestedProjectId: z.uuid().nullable(),
});
export type CampMoveOffer = z.infer<typeof campMoveOfferSchema>;

export const campMoveSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  fromName: z.string().nullable(),
  toName: z.string().nullable(),
  createdAt: z.string(),
});
export type CampMove = z.infer<typeof campMoveSchema>;

export const dismissCampOfferRequestSchema = z.object({ runId: z.uuid() });
export type DismissCampOfferRequest = z.infer<typeof dismissCampOfferRequestSchema>;

export function campMoveLine(move: Pick<CampMove, 'fromName' | 'toName'>): string {
  if (move.toName === null) {
    return `Moved out of ${move.fromName ?? 'its camp'} by you. Later turns work in the chat's own folder.`;
  }
  return `Moved to ${move.toName} by you. Later turns work in ${move.toName}; earlier files stay with their turns.`;
}
