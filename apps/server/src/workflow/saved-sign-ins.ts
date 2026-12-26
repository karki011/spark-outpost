import { signInSites } from '@spark-outpost/contracts';
import { listSignInRows } from '../persistence/browser-sign-ins.ts';
import type { Queryable } from '../persistence/db.ts';
import { chatHome } from '../spark-mcp/tools/browser/context.ts';
import type { SavedSignIn } from './chat-prompt-text.ts';
import type { RunInput } from './run-input.ts';

type SignInFacts = Pick<RunInput, 'identity' | 'provider' | 'reviewRun'>;

export async function savedSignIns(
  db: Queryable,
  input: SignInFacts,
  browserPane: boolean,
): Promise<SavedSignIn[]> {
  if (!browserPane || input.provider === 'acp' || input.reviewRun) return [];
  const { projectId } = await chatHome(db, input.identity.threadId);
  if (!projectId) return [];
  const rows = await listSignInRows(db, projectId);
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    sites: signInSites(row),
    purpose: row.purpose,
  }));
}
