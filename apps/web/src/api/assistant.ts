import {
  assistantEventsSchema,
  assistantHistorySchema,
  assistantSettingsViewSchema,
  homeHandoffResultSchema,
  pilotResponseSchema,
  type PilotRequest,
  type PilotResponse,
  usageSummarySchema,
  type AssistantEvent,
  type AssistantIdentityPatch,
  type AssistantHistory,
  type AssistantSettings,
  type AssistantSettingsView,
  type HomeHandoffRequest,
  type HomeHandoffResult,
  type UsageSummary,
} from '@spark-outpost/contracts';
import { z } from 'zod';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const assistantKeys = {
  settings: ['spark-assistant', 'settings'] as const,
  events: ['spark-assistant', 'events'] as const,
  history: ['spark-assistant', 'history'] as const,
  usage: ['usage-summary', 'assistant'] as const,
};

export function createAssistantApi({ request }: PlaceConnection) {
  return {
    endPilot: (id: string) =>
      request(z.object({ ok: z.literal(true) }), `/spark-assistant/pilot/${id}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(3000),
      }),
    pilot: (input: PilotRequest): Promise<PilotResponse> =>
      request(pilotResponseSchema, '/spark-assistant/pilot', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    settings: (): Promise<AssistantSettingsView> =>
      request(assistantSettingsViewSchema, '/spark-assistant/settings'),
    save: (settings: AssistantSettings): Promise<AssistantSettingsView> =>
      request(assistantSettingsViewSchema, '/spark-assistant/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      }),
    saveIdentity: (patch: AssistantIdentityPatch): Promise<AssistantSettingsView> =>
      request(assistantSettingsViewSchema, '/spark-assistant/identity', {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
    clear: (): Promise<AssistantSettingsView> =>
      request(assistantSettingsViewSchema, '/spark-assistant/clear', {
        method: 'POST',
        body: '{}',
      }),
    newTopic: (): Promise<AssistantSettingsView> =>
      request(assistantSettingsViewSchema, '/spark-assistant/topic', {
        method: 'POST',
        body: '{}',
      }),
    history: (before: string | null): Promise<AssistantHistory> =>
      request(
        assistantHistorySchema,
        `/spark-assistant/history${before ? `?before=${encodeURIComponent(before)}` : ''}`,
      ),
    handoff: (input: HomeHandoffRequest): Promise<HomeHandoffResult> =>
      request(homeHandoffResultSchema, '/spark-assistant/handoff', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    events: (): Promise<AssistantEvent[]> =>
      request(assistantEventsSchema, '/spark-assistant/events').then((result) => result.events),
    usage: (): Promise<UsageSummary> =>
      request(usageSummarySchema, '/usage/summary?scope=assistant'),
  };
}

export const assistantApi = apiFor(LOCAL_CONNECTION, createAssistantApi);
