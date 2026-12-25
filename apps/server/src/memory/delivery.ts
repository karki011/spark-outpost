import type { CampLessonKind, CampMemoryBrief, SparkMemoryBrief } from '@spark-outpost/contracts';
import { campMemoryBlock } from './camp/prompt.ts';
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
  campMemory: CampMemoryBrief | null | undefined,
  projectId: string | null,
): MemoryDelivery {
  const spark = sparkMemoryBlock(memory);
  const camp = campMemoryBlock(campMemory);
  return {
    aboutMe: bullets(aboutMe),
    spark: bullets(spark),
    learned: bullets(learned),
    camp: bullets(camp),
    chars: aboutMe.length + spark.length + learned.length + camp.length,
    projectId,
    campKinds: campMemory?.kinds ?? [],
  };
}
