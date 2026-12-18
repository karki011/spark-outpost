const openers = new Map<string, () => void>();
let pending: string | null = null;

export function onProjectMenuRequest(conversationId: string, open: () => void): () => void {
  openers.set(conversationId, open);
  if (pending === conversationId) {
    pending = null;
    open();
  }
  return () => {
    if (openers.get(conversationId) === open) openers.delete(conversationId);
  };
}

export function requestProjectMenu(conversationId: string): void {
  const open = openers.get(conversationId);
  pending = open ? null : conversationId;
  open?.();
}
