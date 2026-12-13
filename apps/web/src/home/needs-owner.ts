import {
  approvalAttentionKey,
  type ConversationSummary,
  type TeammateView,
} from '@spark-outpost/contracts';

type OwnedChat = Pick<ConversationSummary, 'attention' | 'teammate'>;
type OwningSpark = Pick<TeammateView, 'id' | 'name' | 'face' | 'needsYouKeys'>;

export function needOwner<T extends OwningSpark>(chat: OwnedChat, sparks: readonly T[]): T | null {
  const approvalId = chat.attention?.approvalId;
  if (approvalId) {
    const key = approvalAttentionKey(approvalId);
    const raisedBy = sparks.find((spark) => spark.needsYouKeys.includes(key));
    if (raisedBy) return raisedBy;
  }
  const linked = chat.teammate?.id;
  return (linked && sparks.find((spark) => spark.id === linked)) || null;
}
