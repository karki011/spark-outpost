import type { MemberMessage } from '@spark-outpost/contracts';
import type { AcceptedMessage } from '../persistence/member-messages.ts';
import type { ShotAnchor } from '../run-store/run-inbox.ts';

export interface Acceptance {
  messages: readonly MemberMessage[];
  anchor: ShotAnchor | null;
  overdue: boolean;
  at: Date;
}

export interface DeliveryRecords {
  accepted(
    messages: readonly MemberMessage[],
    anchor: ShotAnchor | null,
    overdue: boolean,
  ): Promise<void>;
  settled(): Promise<void>;
  unrecorded(): AcceptedMessage[];
}

interface RecordOptions {
  runId: string;
  deliver(acceptance: Acceptance): Promise<MemberMessage[]>;
  tell(delivered: readonly MemberMessage[]): Promise<void>;
}

export function deliveryRecords(options: RecordOptions): DeliveryRecords {
  const { runId, deliver, tell } = options;
  const evidence = new Map<string, Omit<AcceptedMessage, 'id'>>();
  const writing = new Set<Promise<void>>();
  const failed: (() => Promise<void>)[] = [];
  return {
    accepted(messages, anchor, overdue) {
      const at = new Date();
      for (const message of messages) evidence.set(message.id, { at, overdue, anchor });
      let delivered: MemberMessage[] | null = null;
      const record = async () => {
        delivered ??= await deliver({ messages, anchor, overdue, at });
        for (const message of messages) evidence.delete(message.id);
        await tell(delivered);
      };
      const written: Promise<void> = record()
        .catch((error: unknown) => {
          console.error(`Run ${runId}: could not record an accepted message`, error);
          failed.push(record);
        })
        .finally(() => writing.delete(written));
      writing.add(written);
      return written;
    },
    async settled() {
      await Promise.all(writing);
      for (const record of failed.splice(0)) {
        await record().catch((error: unknown) =>
          console.error(`Run ${runId}: could not record an accepted message at run end`, error),
        );
      }
    },
    unrecorded: () => [...evidence].map(([id, accepted]) => ({ id, ...accepted })),
  };
}
