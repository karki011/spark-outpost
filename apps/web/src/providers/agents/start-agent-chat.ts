import { forgetDraft, newDraftId, type Api } from '../../api/client.ts';

export async function startAgentChat(api: Api, agentId: string): Promise<string> {
  const conversationId = newDraftId();
  try {
    await api.updateChatSettings(conversationId, { provider: 'acp', acpAgentId: agentId });
  } catch (error) {
    forgetDraft(conversationId);
    throw error;
  }
  return conversationId;
}
