import {
  addSparkMemoryResponseSchema,
  editSparkMemoryResponseSchema,
  memoryCommandResultSchema,
  memoryUndoResultSchema,
  sparkMemoryViewSchema,
  type AddSparkMemoryResponse,
  type EditSparkMemoryResponse,
  type MemoryCommand,
  type MemoryCommandResult,
  type MemoryUndoResult,
  type SparkMemoryView,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const sparkMemoryKey = (sparkId: string) => ['teammates', 'memory', sparkId] as const;

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export function createMemoryApi({ request }: PlaceConnection) {
  return {
    command: (command: MemoryCommand): Promise<MemoryCommandResult> =>
      request(memoryCommandResultSchema, '/memory/commands', json('POST', command)),
    undo: (operationId: string): Promise<MemoryUndoResult> =>
      request(memoryUndoResultSchema, `/memory/commands/${operationId}/undo`, { method: 'POST' }),
    view: (sparkId: string): Promise<SparkMemoryView> =>
      request(sparkMemoryViewSchema, `/teammates/${sparkId}/memory`),
    add: (sparkId: string, operationId: string, text: string): Promise<AddSparkMemoryResponse> =>
      request(
        addSparkMemoryResponseSchema,
        `/teammates/${sparkId}/memory`,
        json('POST', { operationId, text }),
      ),
    edit: (
      sparkId: string,
      lineId: string,
      change: { text: string; revision: number },
    ): Promise<EditSparkMemoryResponse> =>
      request(
        editSparkMemoryResponseSchema,
        `/teammates/${sparkId}/memory/${lineId}`,
        json('PATCH', change),
      ),
    remove: (sparkId: string, lineId: string): Promise<SparkMemoryView> =>
      request(sparkMemoryViewSchema, `/teammates/${sparkId}/memory/${lineId}`, {
        method: 'DELETE',
      }),
  };
}

export const memoryApi = apiFor(LOCAL_CONNECTION, createMemoryApi);
