import type { CampLessonKind, SparkMemoryBrief } from '@spark-outpost/contracts';
import { sparkMemoryBlock } from './prompt.ts';

export interface MemoryDelivery {
  aboutMe: number;
  spark: number;
  learned: number;
  camp: number;
  chars: number;
  projectId: string | null;
  campKinds: readonly CampLessonKind[];
}

function bullets(text: string): number {
  return text.match(/^- /gm)?.length ?? 0;
}

export function memoryDelivery(
  aboutMe: string,
  memory: SparkMemoryBrief | null | undefined,
  learned: string,
  camp: { text: string; kinds: readonly CampLessonKind[] },
  projectId: string | null,
): MemoryDelivery {
  const spark = sparkMemoryBlock(memory);
  return {
    aboutMe: bullets(aboutMe),
    spark: bullets(spark),
    learned: bullets(learned),
    camp: camp.kinds.length,
    chars: aboutMe.length + spark.length + learned.length + camp.text.length,
    projectId,
    campKinds: camp.kinds,
  };
}
