import type { MemoryDestination } from '@spark-outpost/contracts';
import { openMemoryPage } from './memory-route.ts';
import { openSparkMemory } from '../sparks-page/sparks-route.ts';

export function canOpenMemory(target: MemoryDestination): boolean {
  return target.kind === 'about_me' || target.sparkId !== null;
}

export function openMemory(target: MemoryDestination): void {
  if (target.kind === 'about_me') openMemoryPage();
  else if (target.sparkId) openSparkMemory(target.sparkId);
}
