import { pruneChatFolders } from '../chat-files/prune.ts';
import { pruneSparkFolders } from '../crew/prune.ts';
import { sweepBuilderChats } from '../crew-flows/builder-chat.ts';
import { sweepTestRuns } from '../crew-flows/test-run.ts';
import { pruneUnlinkedAttachments } from '../persistence/attachments.ts';
import { pruneProtocolLog } from '../persistence/audit-log.ts';
import { pruneEmptyConversations } from '../persistence/conversations.ts';
import type { Db } from '../persistence/db.ts';
import { pruneSlackLog } from '../persistence/slack.ts';
import { pruneRemoteAudit } from '../remote/store.ts';
import { pruneHostedAudit } from '../hosted/providers.ts';
import type { ActiveWork } from '../diagnostics/event-loop-lag.ts';

const PRUNE_EVERY_MS = 60 * 60 * 1000;
const LOG_RETENTION_DAYS = 90;

export interface StartupPrune {
  db: Db;
  workspaceId: string;
  auditRetentionDays: number;
  chatFolders?: string;
  researchCopies?: string;
  sparkFolders?: string;
  sweepShares?: () => Promise<void>;
  report?: (message: string, error: unknown) => void;
  work?: ActiveWork;
}

export async function sweepAtStart(options: StartupPrune): Promise<void> {
  const report = options.report ?? ((message, error) => console.error(message, error));
  await sweepTestRuns(options).catch((error: unknown) => {
    report('Could not remove test runs left from the last session', error);
  });
}

export async function pruneOldRows(options: StartupPrune): Promise<void> {
  const { db, workspaceId } = options;
  const report = options.report ?? ((message, error) => console.error(message, error));
  const steps: [string, () => Promise<unknown>][] = [
    ['empty chats', () => pruneEmptyConversations(db, workspaceId)],
    ['unlinked attachments', () => pruneUnlinkedAttachments(db, workspaceId)],
    ['old audit entries', () => pruneProtocolLog(db, options.auditRetentionDays)],
    ['old hosted audit entries', () => pruneHostedAudit(db, options.auditRetentionDays)],
    ['old Slack log rows', () => pruneSlackLog(db, LOG_RETENTION_DAYS)],
    ['old remote control entries', () => pruneRemoteAudit(db, LOG_RETENTION_DAYS)],
  ];
  const { chatFolders, researchCopies } = options;
  if (chatFolders)
    steps.push(['folders of removed chats', () => pruneChatFolders(db, chatFolders)]);
  if (researchCopies) {
    steps.push(['research copies of removed chats', () => pruneChatFolders(db, researchCopies)]);
  }
  const { sparkFolders } = options;
  if (sparkFolders) {
    steps.push(['folders of removed Sparks', () => pruneSparkFolders(db, sparkFolders)]);
  }
  steps.push(['builder chats', () => sweepBuilderChats(options)]);
  const { sweepShares } = options;
  if (sweepShares) steps.push(['shared pages', sweepShares]);
  for (const [name, prune] of steps) {
    await prune().catch((error: unknown) => report(`Could not prune ${name}`, error));
  }
}

export interface PruneSchedule {
  stop(): void;
}

export const FIRST_PRUNE_MS = 2 * 60_000;

export function schedulePrune(
  options: StartupPrune,
  everyMs = PRUNE_EVERY_MS,
  prune: (options: StartupPrune) => Promise<void> = pruneOldRows,
  firstMs = FIRST_PRUNE_MS,
): PruneSchedule {
  const report = options.report ?? ((message, error) => console.error(message, error));
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    const done = options.work?.begin('hourly prune');
    try {
      await prune(options);
    } catch (error) {
      report('Could not prune old rows', error);
    } finally {
      done?.();
      running = false;
    }
  };
  const first = setTimeout(() => void tick(), firstMs);
  first.unref();
  const timer = setInterval(() => void tick(), everyMs);
  timer.unref();
  return {
    stop() {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
