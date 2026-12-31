import {
  memoryHistoryStateSchema,
  memoryInventorySchema,
  type MemoryHistoryState,
  type MemoryInventory,
  type MemoryPreviewChoice,
} from '@spark-outpost/contracts';
import type { PlaceConnection } from '../places/place.ts';

export const memoryHistoryKey = ['memory-history'] as const;

export const memoryInventoryKey = (choice: MemoryPreviewChoice) =>
  [...memoryHistoryKey, 'inventory', choice.range, choice.includeArchived] as const;

export function createMemoryHistoryApi({ request }: PlaceConnection) {
  const change = (path: string, method: string, body: unknown = {}): Promise<MemoryHistoryState> =>
    request(memoryHistoryStateSchema, `/memory/history${path}`, {
      method,
      body: JSON.stringify(body),
    });

  return {
    state: (): Promise<MemoryHistoryState> => request(memoryHistoryStateSchema, '/memory/history'),
    inventory: (choice: MemoryPreviewChoice): Promise<MemoryInventory> =>
      request(
        memoryInventorySchema,
        `/memory/history/inventory?range=${choice.range}&archived=${choice.includeArchived}`,
      ),
    setEnabled: (enabled: boolean) => change('/setting', 'PUT', { enabled }),
    start: (choice: MemoryPreviewChoice) => change('/preview', 'POST', choice),
    stop: () => change('/preview/stop', 'POST'),
    resume: () => change('/preview/resume', 'POST'),
    clear: () => change('/preview', 'DELETE'),
  };
}
