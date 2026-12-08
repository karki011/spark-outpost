import type { AgreedPlans } from '@spark-outpost/contracts';
import { conversationRoots } from '../persistence/conversation-projects.ts';
import type { Queryable } from '../persistence/db.ts';
import { planDocuments, planDraft } from '../persistence/plan-documents.ts';
import { staleFiles } from './plan-staleness.ts';

export async function agreedPlans(db: Queryable, conversationId: string): Promise<AgreedPlans> {
  const [documents, draft] = await Promise.all([
    planDocuments(db, conversationId),
    planDraft(db, conversationId),
  ]);
  const approved = documents.findLast((document) => document.status === 'approved');
  if (!approved) return { documents, staleFiles: [], draft };
  const [root] = await conversationRoots(db, conversationId);
  return { documents, staleFiles: await staleFiles(root ?? null, approved), draft };
}
