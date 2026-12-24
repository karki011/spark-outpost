import { chatMayReuseBranch } from '../persistence/chat-worktrees.ts';
import type { Queryable } from '../persistence/db.ts';
import { earlierShipBranchName, shipBranchName } from '../ship/branch.ts';

export interface ChatBranchRequest {
  prefix: string;
  title: string;
  conversationId: string;
  projectId: string;
  local: readonly string[];
}

export async function chatBranchName(db: Queryable, request: ChatBranchRequest): Promise<string> {
  const { prefix, title, conversationId, projectId, local } = request;
  const earlier = earlierShipBranchName(prefix, title, conversationId);
  if (
    local.includes(earlier) &&
    (await chatMayReuseBranch(db, conversationId, projectId, earlier))
  ) {
    return earlier;
  }
  return shipBranchName(prefix, title, conversationId);
}
