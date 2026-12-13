import type { TeammateDraft } from '../teammates/teammate-draft.ts';

export interface IdentityDraft {
  draft: TeammateDraft;
  section: string;
}

const drafts = new Map<string, IdentityDraft>();

export function identityDraft(sparkId: string): IdentityDraft | null {
  return drafts.get(sparkId) ?? null;
}

export function keepIdentityDraft(sparkId: string, draft: IdentityDraft | null): void {
  if (draft) drafts.set(sparkId, draft);
  else drafts.delete(sparkId);
}
