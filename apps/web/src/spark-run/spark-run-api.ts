import { z } from 'zod';
import {
  conversationTagsResponseSchema,
  sparkRunBoardResponseSchema,
  sparkRunListResponseSchema,
  sparkRunSummaryResponseSchema,
  workItemDetailSchema,
  workItemSchema,
  type ConversationTagsResponse,
  type CreateWorkItemRequest,
  type PutConversationTagsRequest,
  type SparkRunBoardResponse,
  type SparkRunListResponse,
  type SparkRunSummaryResponse,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkItemDetail,
} from '@spark-outpost/contracts';
import { request } from '../api/client.ts';

export const sparkRunKeys = {
  all: ['spark-run'] as const,
  runs: (query: string) => ['spark-run', 'runs', query] as const,
  summary: (query: string) => ['spark-run', 'summary', query] as const,
  board: ['spark-run', 'board'] as const,
  workItem: (id: string) => ['spark-run', 'work-item', id] as const,
  tags: (conversationId: string) => ['spark-run', 'tags', conversationId] as const,
};

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const sparkRunApi = {
  runs: (query: string, cursor?: string): Promise<SparkRunListResponse> => {
    const params = new URLSearchParams(query);
    if (cursor) params.set('cursor', cursor);
    return request(sparkRunListResponseSchema, `/spark-run/runs?${params}`);
  },
  summary: (query: string): Promise<SparkRunSummaryResponse> =>
    request(sparkRunSummaryResponseSchema, `/spark-run/summary?${query}`),
  board: (): Promise<SparkRunBoardResponse> =>
    request(sparkRunBoardResponseSchema, '/spark-run/board'),
  workItem: (id: string): Promise<WorkItemDetail> =>
    request(workItemDetailSchema, `/spark-run/work-items/${id}`),
  track: (body: CreateWorkItemRequest): Promise<WorkItem> =>
    request(workItemSchema, '/spark-run/work-items', { method: 'POST', ...json(body) }),
  update: (id: string, body: UpdateWorkItemRequest): Promise<WorkItem> =>
    request(workItemSchema, `/spark-run/work-items/${id}`, { method: 'PATCH', ...json(body) }),
  stopTracking: (id: string): Promise<null> =>
    request(z.null(), `/spark-run/work-items/${id}`, { method: 'DELETE' }),
  tags: (conversationId: string): Promise<ConversationTagsResponse> =>
    request(conversationTagsResponseSchema, `/conversations/${conversationId}/tags`),
  putTags: (
    conversationId: string,
    body: PutConversationTagsRequest,
  ): Promise<ConversationTagsResponse> =>
    request(conversationTagsResponseSchema, `/conversations/${conversationId}/tags`, {
      method: 'PUT',
      ...json(body),
    }),
};
