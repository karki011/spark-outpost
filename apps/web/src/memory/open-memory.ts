import type { MemoryDestination } from '@spark-outpost/contracts';
import { openCampBriefing, openMemoryPage } from './memory-route.ts';
import { openSparkMemory } from '../sparks-page/sparks-route.ts';

export function canOpenMemory(target: MemoryDestination): boolean {
  if (target.kind === 'camp') return target.campId !== null;
  return target.kind === 'about_me' || target.sparkId !== null;
}

export function openMemory(target: MemoryDestination): void {
  if (target.kind === 'about_me') openMemoryPage();
  else if (target.kind === 'camp') {
    if (target.campId) openCampBriefing(target.campId);
  } else if (target.sparkId) openSparkMemory(target.sparkId);
}
