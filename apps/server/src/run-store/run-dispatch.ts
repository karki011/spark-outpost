import type { RecapRunKind } from '../persistence/week-recaps.ts';

export type RunKind =
  | { kind: 'plugin_review' }
  | { kind: 'recap'; recap: RecapRunKind }
  | { kind: 'meeting_notes' }
  | { kind: 'digest' }
  | { kind: 'chat_suggestions' }
  | { kind: 'chat' };

export interface RunDispatch {
  runKind(runId: string): Promise<RunKind>;
  sendNextQueued(runId: string): Promise<void>;
}
