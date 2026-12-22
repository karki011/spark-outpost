import { api, forgetDraft, newDraftId } from '../../api/client.ts';

export async function startAgentChat(agentId: string): Promise<string> {
  const conversationId = newDraftId();
  try {
    await api.updateChatSettings(conversationId, { provider: 'acp', acpAgentId: agentId });
  } catch (error) {
    forgetDraft(conversationId);
    throw error;
  }
  return conversationId;
}
