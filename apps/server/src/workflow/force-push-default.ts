import type { ApprovalRequest } from '../approvals/decide.ts';
import { forcePush } from '../approvals/git-commands.ts';
import { defaultBranch } from '../projects/chat-worktrees.ts';
export async function forcePushDefault(request: ApprovalRequest): Promise<string | null> {
  const root = request.roots[0]?.path;
  if (!root || !request.command || forcePush(request.command)?.kind !== 'ask') return null;
  return defaultBranch(root).catch(() => null);
}
