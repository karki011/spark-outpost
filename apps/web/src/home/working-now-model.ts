import type { TeammateView } from '@spark-outpost/contracts';
import { workLine } from '../sparks-page/spark-live-model.ts';
import type { RunItem } from './home-model.ts';

type WorkingSpark = Pick<TeammateView, 'id' | 'name' | 'face' | 'state' | 'workingIn'>;

export interface WorkRow<T extends WorkingSpark> {
  key: string;
  spark: T | null;
  title: string;
  line: string;
  conversationId: string;
}

export const NO_SPARK = 'No Spark';

export function workingNow<T extends WorkingSpark>(
  sparks: readonly T[],
  running: readonly RunItem[],
  campOf: (item: RunItem) => string,
): WorkRow<T>[] {
  const bySpark = sparks.flatMap((spark) =>
    spark.workingIn.map((work) => ({
      key: `${spark.id}:${work.runId}`,
      spark,
      title: `${spark.name} · ${work.conversationTitle}`,
      line: workLine(work),
      conversationId: work.conversationId,
    })),
  );
  const sparkIds = new Set(sparks.map((spark) => spark.id));
  const covered = new Set(
    sparks.flatMap((spark) =>
      spark.workingIn.filter((work) => work.kind === 'chat').map((work) => work.conversationId),
    ),
  );
  const alone = running
    .filter(
      ({ chat }) => !covered.has(chat.id) && !(chat.teammate && sparkIds.has(chat.teammate.id)),
    )
    .map((item) => ({
      key: item.chat.id,
      spark: null,
      title: item.chat.title,
      line: `Chat · ${campOf(item)} · ${NO_SPARK}`,
      conversationId: item.chat.id,
    }));
  return [...bySpark, ...alone];
}
