import { z } from 'zod';
import { createDraftDefaults } from './draft-defaults.ts';
import {
  agentCommandsResponseSchema,
  annotationListSchema,
  type AgentCommandsResponse,
  type AnnotationInput,
  type MessageAnnotation,
  EMPTY_CONVERSATION_USAGE,
  UNTITLED_CONVERSATION,
  usageSummarySchema,
  type UsageSummary,
  planUsageListSchema,
  type PlanUsageList,
  chatSettingsSchema,
  providerCapabilitiesSchema,
  type ChatSettings,
  type ProviderCapabilities,
  type ProviderId,
  type UpdateChatSettingsRequest,
  type UpdateConversationRequest,
  conversationDetailSchema,
  conversationRunsSchema,
  conversationSummarySchema,
  runSchema,
  sendMessageResponseSchema,
  type ConversationDetail,
  type ConversationRuns,
  type ConversationSummary,
  type Run,
  type SendMessageResponse,
} from '@spark-outpost/contracts';

export class ApiError extends Error {
  readonly status: number;
  readonly url: string | null;
  readonly body: unknown;

  constructor(status: number, message: string, url: string | null = null, body: unknown = null) {
    super(message);
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch (cause) {
    if (init?.signal?.aborted) throw cause;
    throw new ApiError(0, 'The server could not be reached.', url);
  }
}

async function read<T>(schema: z.ZodType<T>, response: Response, url: string): Promise<T> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : `The server responded with ${response.status}.`;
    throw new ApiError(response.status, message, url, payload);
  }
  return schema.parse(payload);
}

export async function request<T>(
  schema: z.ZodType<T>,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const url = `/api${path}`;
  return read(schema, await send(url, init), url);
}

const KEPT_DETAILS = 12;

interface KeptDetail {
  etag: string;
  detail: ConversationDetail;
}

const keptDetails = new Map<string, KeptDetail>();

function keepDetail(id: string, kept: KeptDetail): ConversationDetail {
  keptDetails.delete(id);
  keptDetails.set(id, kept);
  const oldest = keptDetails.keys().next();
  if (keptDetails.size > KEPT_DETAILS && !oldest.done) keptDetails.delete(oldest.value);
  return kept.detail;
}

async function fetchConversationDetail(id: string): Promise<ConversationDetail> {
  const url = `/api/conversations/${id}`;
  const kept = keptDetails.get(id);
  const response = await send(url, kept ? { headers: { 'If-None-Match': kept.etag } } : undefined);
  const etag = response.headers.get('ETag');
  if (kept && (response.status === 304 || (response.ok && etag === kept.etag))) {
    void response.body?.cancel();
    return keepDetail(id, kept);
  }
  const detail = await read(conversationDetailSchema, response, url);
  if (etag) return keepDetail(id, { etag, detail });
  keptDetails.delete(id);
  return detail;
}

const drafts = new Set<string>();
const shownSettings = new Map<string, ChatSettings>();
const turns = new Map<string, Promise<unknown>>();

function forget(id: string): void {
  drafts.delete(id);
  shownSettings.delete(id);
  turns.delete(id);
}

function asUpdate(settings: ChatSettings): UpdateChatSettingsRequest | null {
  if (!settings.provider) return null;
  return {
    provider: settings.provider,
    model: settings.model,
    effort: settings.effort,
    agentMode: settings.agentMode,
    level: settings.level,
    options: settings.options,
    ...(settings.acpAgentId === undefined ? {} : { acpAgentId: settings.acpAgentId }),
    ...(settings.fast === undefined ? {} : { fast: settings.fast }),
  };
}

function unconfirmed(
  id: string,
  update: UpdateChatSettingsRequest = {},
): UpdateChatSettingsRequest | null {
  const now = draftDefaults.current();
  const shown = drafts.has(id) ? (shownSettings.get(id) ?? now) : null;
  if (!shown || update.provider !== undefined) return null;
  const confirmed =
    !draftDefaults.pending() && now !== null && JSON.stringify(shown) === JSON.stringify(now);
  return confirmed ? null : asUpdate(shown);
}

function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
  if (!drafts.has(id)) return run();
  const next = (turns.get(id) ?? Promise.resolve()).then(run, run);
  turns.set(
    id,
    next.catch(() => undefined),
  );
  return next;
}

function patchSettings(id: string, update: UpdateChatSettingsRequest): Promise<ChatSettings> {
  return request(chatSettingsSchema, `/conversations/${id}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(update),
  }).then(saved(id));
}

export function newDraftId(): string {
  const id = crypto.randomUUID();
  drafts.add(id);
  return id;
}

export function forgetDraft(conversationId: string): void {
  forget(conversationId);
}

export function isDraft(conversationId: string): boolean {
  return drafts.has(conversationId);
}

export const draftDefaults = createDraftDefaults(() => api.getChatDefaults());

function saved<T>(conversationId: string): (result: T) => T {
  return (result) => {
    forget(conversationId);
    return result;
  };
}

export const api = {
  health: (): Promise<{ ok: boolean }> => request(z.object({ ok: z.boolean() }), '/health'),
  listConversations: (): Promise<ConversationSummary[]> =>
    request(z.array(conversationSummarySchema), '/conversations'),
  listConversationsAfter: (id: string): Promise<ConversationSummary[]> =>
    request(
      z.array(conversationSummarySchema),
      `/conversations?${new URLSearchParams({ after: id }).toString()}`,
    ),
  listHealthConversations: (): Promise<ConversationSummary[]> =>
    request(z.array(conversationSummarySchema), '/conversations?health=1'),
  searchConversations: (query: string, signal?: AbortSignal): Promise<ConversationSummary[]> =>
    request(
      z.array(conversationSummarySchema),
      `/conversations?${new URLSearchParams({ q: query }).toString()}`,
      { signal: signal ?? null },
    ),
  orderPinned: (conversationIds: string[]): Promise<null> =>
    request(z.null(), '/conversations/pinned-order', {
      method: 'PUT',
      body: JSON.stringify({ conversationIds }),
    }),
  updateConversation: (
    id: string,
    update: UpdateConversationRequest,
  ): Promise<ConversationSummary> =>
    request(conversationSummarySchema, `/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(update),
    }),
  dismissCampOffer: (id: string, runId: string): Promise<null> =>
    request(z.null(), `/conversations/${id}/camp-offer/dismiss`, {
      method: 'POST',
      body: JSON.stringify({ runId }),
    }),
  markConversationSeen: (id: string): Promise<null> =>
    request(z.null(), `/conversations/${id}/seen`, { method: 'POST', body: '{}' }),
  resetSessionDraft: (id: string): Promise<ConversationSummary> =>
    request(conversationSummarySchema, '/conversations', {
      method: 'POST',
      body: JSON.stringify({ id, sessionType: 'chat' }),
    }),
  startFreshSession: (id: string): Promise<{ closed: number }> =>
    request(z.object({ closed: z.number() }), `/conversations/${id}/fresh-session`, {
      method: 'POST',
      body: '{}',
    }),
  getAgentCommands: async (id: string): Promise<AgentCommandsResponse> => {
    if (drafts.has(id)) return { provider: null, commands: [] };
    return request(agentCommandsResponseSchema, `/conversations/${id}/agent-commands`);
  },
  deleteConversation: (id: string): Promise<null> =>
    request(z.null(), `/conversations/${id}`, { method: 'DELETE', keepalive: true }),
  getConversation: async (id: string): Promise<ConversationDetail> => {
    if (drafts.has(id)) {
      const settings = await draftDefaults.get();
      if (drafts.has(id)) {
        shownSettings.set(id, settings);
        return draftConversation(id, settings);
      }
    }
    return fetchConversationDetail(id).catch(async (error: unknown) => {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      return draftConversation(id, await api.getChatDefaults());
    });
  },
  conversationGone: (id: string): Promise<boolean> =>
    fetchConversationDetail(id).then(
      (detail) => detail.conversation.archivedAt !== null,
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return true;
        throw error;
      },
    ),
  getConversationRuns: (id: string): Promise<ConversationRuns> =>
    request(conversationRunsSchema, `/conversations/${id}/runs`),
  getChatDefaults: (): Promise<ChatSettings> =>
    request(chatSettingsSchema, '/chat-settings/defaults'),
  sendMessage: (
    conversationId: string,
    id: string,
    content: string,
    attachmentIds: string[] = [],
    annotations: AnnotationInput[] = [],
  ): Promise<SendMessageResponse> =>
    inTurn(conversationId, async () => {
      const shown = unconfirmed(conversationId);
      if (shown) await patchSettings(conversationId, shown);
      return request(sendMessageResponseSchema, `/conversations/${conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          id,
          content,
          attachmentIds,
          annotations,
          source: 'ui',
        }),
      }).then(saved(conversationId));
    }),
  continueRun: (runId: string, id: string): Promise<SendMessageResponse> =>
    request(sendMessageResponseSchema, `/runs/${runId}/continue`, {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  startFreshAfter: (runId: string): Promise<Run> =>
    request(runSchema, `/runs/${runId}/start-fresh`, { method: 'POST', body: '{}' }),
  listAnnotations: async (conversationId: string): Promise<MessageAnnotation[]> => {
    if (drafts.has(conversationId)) return [];
    const list = await request(
      annotationListSchema,
      `/conversations/${conversationId}/annotations`,
    );
    return list.annotations;
  },
  cancelRun: (runId: string, signal?: AbortSignal): Promise<Run> =>
    request(runSchema, `/runs/${runId}/cancel`, {
      method: 'POST',
      body: '{}',
      ...(signal ? { signal } : {}),
    }),
  updateChatSettings: (
    conversationId: string,
    update: UpdateChatSettingsRequest,
  ): Promise<ChatSettings> =>
    inTurn(conversationId, () =>
      patchSettings(conversationId, { ...unconfirmed(conversationId, update), ...update }),
    ),
  getCapabilities: (provider: ProviderId, refresh = false): Promise<ProviderCapabilities> =>
    request(
      providerCapabilitiesSchema,
      `/providers/${provider}/capabilities${refresh ? '?refresh=1' : ''}`,
    ),
  getUsageSummary: (): Promise<UsageSummary> => request(usageSummarySchema, '/usage/summary'),
  getPlanUsage: (): Promise<PlanUsageList> => request(planUsageListSchema, '/usage/plan-limits'),
};

function draftConversation(id: string, settings: ChatSettings): ConversationDetail {
  return {
    conversation: {
      id,
      title: UNTITLED_CONVERSATION,
      updatedAt: new Date().toISOString(),
      projectIds: [],
      latestRun: null,
      archivedAt: null,
      pinnedAt: null,
      pinnedOrder: null,
      projectOrder: null,
      unread: false,
      needsInput: false,
      attention: null,
      titleSource: 'message',
      category: null,
    },
    messages: [],
    runs: [],
    activity: {},
    settings,
    usageTotals: EMPTY_CONVERSATION_USAGE,
    tasks: [],
    approvals: [],
  };
}

export const queryKeys = {
  conversations: ['conversations'] as const,
  olderConversations: ['older-conversations'] as const,
  healthConversations: ['conversations', 'health'] as const,
  conversation: (id: string) => ['conversations', id] as const,
  agentCommands: (id: string) => ['conversations', id, 'agent-commands'] as const,
  annotations: (id: string) => ['conversations', id, 'annotations'] as const,
  conversationSearches: ['conversation-search'] as const,
  conversationSearch: (query: string) => ['conversation-search', query] as const,
  allCapabilities: ['capabilities'] as const,
  capabilities: (provider: ProviderId) => ['capabilities', provider] as const,
  usageSummary: ['usage-summary'] as const,
  planUsage: ['plan-usage'] as const,
};

export const CAPABILITIES_STALE_MS = 60 * 60 * 1000;

export function capabilitiesQuery(provider: ProviderId) {
  return {
    queryKey: queryKeys.capabilities(provider),
    queryFn: () => api.getCapabilities(provider),
  };
}
