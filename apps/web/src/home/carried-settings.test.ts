import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ConversationDetail,
  ProviderSetup,
  UpdateChatSettingsRequest,
} from '@spark-outpost/contracts';
import { createApi, ApiError, newDraftId } from '../api/client.ts';
import { applyCarry, carriedSettings, isStartedChat } from './carried-settings.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);

const PROJECT = '0b8e7f4c-1d2a-4e5b-8c9d-0a1b2c3d4e5f';
const AGENT = '00000000-0000-4000-8000-0000000000a1';
const DEFAULTS = {
  provider: 'claude',
  model: null,
  effort: null,
  permission: 'ask',
  agentMode: null,
  level: null,
  options: {},
};

async function draftDetail(): Promise<ConversationDetail> {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(DEFAULTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
  return api.getConversation(newDraftId());
}

const providers: ProviderSetup[] = [];

afterEach(() => vi.unstubAllGlobals());

describe('settings carried into the next Home draft', () => {
  it('carries the project, mode and level the user picked', async () => {
    const detail = await draftDetail();
    detail.conversation.projectIds = [PROJECT];
    detail.settings = { ...detail.settings, agentMode: 'default', level: 'hands-off' };
    expect(carriedSettings(detail, providers)).toEqual({
      projectIds: [PROJECT],
      provider: 'claude',
      agentMode: 'default',
      level: 'hands-off',
    });
  });

  it('leaves the project out when none was picked', async () => {
    const detail = await draftDetail();
    expect(carriedSettings(detail, providers)).toEqual({ provider: 'claude' });
  });

  it('carries the custom agent the user picked', async () => {
    const detail = await draftDetail();
    detail.settings = { ...detail.settings, provider: 'acp', acpAgentId: AGENT };
    expect(carriedSettings(detail, providers)).toEqual({ provider: 'acp', acpAgentId: AGENT });
  });

  it('carries nothing from a teammate chat', async () => {
    const detail = await draftDetail();
    detail.conversation.teammate = { id: 'scout', name: 'Scout' } as never;
    expect(carriedSettings(detail, providers)).toBeNull();
  });

  it('tells a started chat from an unsent draft', async () => {
    const detail = await draftDetail();
    expect(isStartedChat(detail)).toBe(false);
    detail.messages = [{} as never];
    expect(isStartedChat(detail)).toBe(true);
  });
});

describe('applyCarry', () => {
  it('keeps the camp and the other settings when only the model is refused', async () => {
    const carried = {
      projectIds: [PROJECT],
      provider: 'claude' as const,
      model: 'claude-nope-9',
      effort: 'low',
      agentMode: 'auto',
      level: 'full-auto' as const,
    };
    const save = vi.fn(async (settings: UpdateChatSettingsRequest) => {
      if (settings.model) throw new ApiError(400, 'Claude does not offer claude-nope-9.');
    });
    expect(await applyCarry(save, carried)).toBe(false);
    expect(save).toHaveBeenLastCalledWith({
      projectIds: [PROJECT],
      provider: 'claude',
      effort: 'low',
      agentMode: 'auto',
      level: 'full-auto',
    });
  });

  it('retries only for the model refusal, never for any other failure', async () => {
    const carried = { provider: 'claude' as const, model: 'haiku', effort: 'low' };
    for (const error of [
      new ApiError(500, 'Claude does not offer haiku.'),
      new ApiError(400, 'Connect this provider before using it in a chat.'),
      new ApiError(400, 'Claude does not offer opus.'),
      new Error('offline'),
    ]) {
      const save = vi.fn(async () => {
        throw error;
      });
      expect(await applyCarry(save, carried)).toBe(false);
      expect(save).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps everything it can save, and tries once when no model is carried', async () => {
    const save = vi.fn(async () => undefined);
    expect(await applyCarry(save, { model: 'haiku' })).toBe(true);
    const refused = vi.fn(async () => {
      throw new Error('no');
    });
    expect(await applyCarry(refused, { effort: 'low' })).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
