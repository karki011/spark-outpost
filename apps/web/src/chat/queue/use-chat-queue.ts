import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AgentCommand,
  AgentCommandsResponse,
  Attachment,
  AnnotationInput,
  ConversationDetail,
  QueuedMessage,
  QueueResponse,
} from '@spark-outpost/contracts';
import { ApiError, queryKeys, useApi } from '../../api/client.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { inOrder, movedIds, queuedItem } from './queue-model.ts';
import { createQueueApi } from './queue-api.ts';
import { stopSent } from '../use-stop.ts';
import { withSteer } from '../steer/steer-model.ts';

const NO_QUEUE: QueuedMessage[] = [];
const NO_COMMANDS: AgentCommand[] = [];

export interface ChatQueue {
  items: readonly QueuedMessage[];
  commands: readonly AgentCommand[];
  add: (
    content: string,
    attachments?: readonly Attachment[],
    annotations?: readonly AnnotationInput[],
    fromCommand?: boolean,
  ) => Promise<void>;
  edit: (id: string, content: string) => Promise<void>;
  remove: (id: string) => void;
  move: (id: string, delta: -1 | 1) => void;
  sendNow: (id: string) => void;
  sendFirst: (
    content: string,
    attachments?: readonly Attachment[],
    annotations?: readonly AnnotationInput[],
  ) => Promise<void>;
  error: string | null;
}

type Change =
  | {
      kind: 'add';
      id: string;
      content: string;
      attachmentIds: string[];
      annotations: AnnotationInput[];
      fromCommand: boolean;
    }
  | { kind: 'edit'; id: string; content: string }
  | { kind: 'remove'; id: string }
  | { kind: 'order'; ids: string[] }
  | { kind: 'send'; id: string }
  | {
      kind: 'first';
      id: string;
      content: string;
      attachmentIds: string[];
      annotations: AnnotationInput[];
    };

function call(
  queueApi: ReturnType<typeof createQueueApi>,
  conversationId: string,
  change: Change,
): Promise<QueueResponse> {
  switch (change.kind) {
    case 'add':
      return queueApi.add(
        conversationId,
        change.id,
        change.content,
        undefined,
        change.attachmentIds,
        change.annotations,
        change.fromCommand,
      );
    case 'edit':
      return queueApi.edit(conversationId, change.id, change.content);
    case 'remove':
      return queueApi.remove(conversationId, change.id);
    case 'order':
      return queueApi.order(conversationId, change.ids);
    case 'send':
      return queueApi.sendNow(conversationId, change.id);
    case 'first':
      return queueApi.sendFirst(
        conversationId,
        change.id,
        change.content,
        change.attachmentIds,
        change.annotations,
      );
  }
}

function applied(queue: readonly QueuedMessage[], change: Change): QueuedMessage[] {
  switch (change.kind) {
    case 'add':
      return queue.some((item) => item.id === change.id)
        ? [...queue]
        : [
            ...queue,
            {
              ...queuedItem(change.id, change.content, queue),
              attachmentIds: change.attachmentIds,
              annotations: change.annotations.map((annotation) => ({
                ...annotation,
                note: annotation.note ?? '',
              })),
              ...(change.fromCommand ? { fromCommand: true } : {}),
            },
          ];
    case 'edit':
      return queue.map((item) =>
        item.id === change.id ? { ...item, content: change.content } : item,
      );
    case 'remove':
    case 'send':
    case 'first':
      return queue.filter((item) => item.id !== change.id);
    case 'order':
      return inOrder(queue, change.ids);
  }
}

function sentNow(
  queue: readonly QueuedMessage[],
  change: Change,
): {
  id: string;
  content: string;
  attachmentIds?: string[] | undefined;
  annotations?: AnnotationInput[] | undefined;
} | null {
  if (change.kind === 'first') return change;
  if (change.kind === 'send') return queue.find((item) => item.id === change.id) ?? null;
  return null;
}

function afterChange(detail: ConversationDetail, change: Change, now: string): ConversationDetail {
  const queue = detail.queue ?? NO_QUEUE;
  const steer = sentNow(queue, change);
  const next = { ...detail, queue: applied(queue, change) };
  return steer
    ? withSteer(next, steer.id, steer.content, now, steer.attachmentIds, steer.annotations)
    : next;
}

export function useChatQueue(
  conversationId: string,
  queue: readonly QueuedMessage[] | undefined,
): ChatQueue {
  const api = useApi();
  const queueApi = usePlaceApi(createQueueApi);
  const queryClient = useQueryClient();
  const key = queryKeys.conversation(conversationId);
  const setQueue = (next: (current: readonly QueuedMessage[]) => QueuedMessage[]) =>
    queryClient.setQueryData<ConversationDetail>(key, (detail) =>
      detail ? { ...detail, queue: next(detail.queue ?? NO_QUEUE) } : detail,
    );
  const mutation = useMutation({
    mutationKey: ['queue', conversationId],
    mutationFn: async (change: Change) => {
      await stopSent(conversationId);
      return call(queueApi, conversationId, change);
    },
    retry: (failures, error) => failures < 2 && error instanceof ApiError && error.status === 0,
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const now = new Date().toISOString();
      queryClient.setQueryData<ConversationDetail>(key, (detail) =>
        detail ? afterChange(detail, change, now) : detail,
      );
    },
    onSuccess: (response, change) => {
      setQueue(() => response.queue);
      if (change.kind === 'add' || change.kind === 'send' || change.kind === 'first') {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
    onError: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const known = useQuery<AgentCommandsResponse>({
    queryKey: queryKeys.agentCommands(conversationId),
    queryFn: () => api.getAgentCommands(conversationId),
    enabled: false,
  });
  const commands = known.data?.turnCommands ?? NO_COMMANDS;
  const items = queue ?? NO_QUEUE;
  const { mutate, mutateAsync } = mutation;
  const error = mutation.error?.message ?? null;
  return useMemo(() => {
    return {
      items,
      error,
      commands,
      add: async (content, attachments = [], annotations = [], fromCommand = false) => {
        await mutateAsync({
          kind: 'add',
          id: crypto.randomUUID(),
          content,
          attachmentIds: attachments.map((file) => file.id),
          annotations: [...annotations],
          fromCommand,
        });
      },
      edit: async (id, content) => {
        await mutateAsync({ kind: 'edit', id, content });
      },
      remove: (id) => mutate({ kind: 'remove', id }),
      move: (id, delta) => {
        const ids = movedIds(items, id, delta);
        if (ids) mutate({ kind: 'order', ids });
      },
      sendNow: (id) => mutate({ kind: 'send', id }),
      sendFirst: async (content, attachments = [], annotations = []) => {
        await mutateAsync({
          kind: 'first',
          id: crypto.randomUUID(),
          content,
          attachmentIds: attachments.map((file) => file.id),
          annotations: [...annotations],
        });
      },
    };
  }, [items, commands, error, mutate, mutateAsync]);
}
