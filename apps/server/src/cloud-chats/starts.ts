import { startHostedRunResponseSchema } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { HostedSparkError } from '../hosted-sparks/client.ts';
import type { HostedSparks } from '../hosted-sparks/service.ts';
import { cloudStartOf, failCloudStart, markCloudStart, type CloudStart } from './store.ts';

export interface CloudStartTiming {
  timeoutMs: number;
  deadlineMs: number;
}

export const CLOUD_START_TIMING: CloudStartTiming = {
  timeoutMs: 11 * 60_000,
  deadlineMs: 12 * 60_000,
};

interface CloudStartDeps {
  db: Db;
  workspaceId: string;
  sparks: HostedSparks;
  timing: CloudStartTiming;
}

const STILL_GOING = new Set(['timed-out', 'unreachable', 'bad-response']);

export function signInLine(name: string): string {
  return `Sign in to ${name} to see this chat.`;
}

export function notStartedLine(name: string): string {
  return `${name} didn’t start this chat. Retry starts it again with the same message.`;
}

export function cloudStarts({ db, workspaceId, sparks, timing }: CloudStartDeps) {
  const inFlight = new Map<string, Promise<void>>();

  const send = async (id: string, start: CloudStart) => {
    if (!start.connectionId) {
      await failCloudStart(db, workspaceId, id, start.attempt, signInLine(start.sparkName));
      return;
    }
    if (!start.messageId || !start.task) {
      await failCloudStart(db, workspaceId, id, start.attempt, notStartedLine(start.sparkName));
      return;
    }
    try {
      await sparks.call(
        start.connectionId,
        '/api/spark-run/new-run',
        startHostedRunResponseSchema,
        {
          method: 'POST',
          body: {
            id,
            messageId: start.messageId,
            task: start.task,
            repositoryId: start.repositoryId,
            publish: start.repositoryId ? 'pull_request' : 'keep',
          },
          timeoutMs: timing.timeoutMs,
        },
      );
      await markCloudStart(db, workspaceId, id, 'started');
    } catch (error) {
      if (error instanceof HostedSparkError && STILL_GOING.has(error.kind)) return;
      const message =
        error instanceof HostedSparkError ? error.message : notStartedLine(start.sparkName);
      await failCloudStart(db, workspaceId, id, start.attempt, message);
    }
  };

  return {
    begin(id: string): void {
      if (inFlight.has(id)) return;
      const attempt = cloudStartOf(db, workspaceId, id)
        .then((start) => send(id, start))
        .catch(() => undefined)
        .finally(() => inFlight.delete(id));
      inFlight.set(id, attempt);
    },
    busy: (id: string) => inFlight.has(id),
    settled: (id: string) => inFlight.get(id) ?? Promise.resolve(),
    pastDeadline: (start: CloudStart) => Date.now() - start.sentAt.getTime() > timing.deadlineMs,
  };
}

export type CloudStarts = ReturnType<typeof cloudStarts>;
