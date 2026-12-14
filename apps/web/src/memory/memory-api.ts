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
import { request } from '../api/client.ts';

export const sparkMemoryKey = (sparkId: string) => ['teammates', 'memory', sparkId] as const;

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const memoryApi = {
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
    request(sparkMemoryViewSchema, `/teammates/${sparkId}/memory/${lineId}`, { method: 'DELETE' }),
};
