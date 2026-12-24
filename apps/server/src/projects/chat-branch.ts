import { otherChatOwnsBranch } from '../persistence/chat-worktrees.ts';
import type { Queryable } from '../persistence/db.ts';
import { earlierShipBranchName, shipBranchName } from '../ship/branch.ts';

export interface ChatBranchRequest {
  prefix: string;
  title: string;
  conversationId: string;
  root: string;
  local: readonly string[];
}

export async function chatBranchName(db: Queryable, request: ChatBranchRequest): Promise<string> {
  const { prefix, title, conversationId, root, local } = request;
  const earlier = earlierShipBranchName(prefix, title, conversationId);
  const reusable =
    local.includes(earlier) && !(await otherChatOwnsBranch(db, conversationId, root, earlier));
  return reusable ? earlier : shipBranchName(prefix, title, conversationId);
}
