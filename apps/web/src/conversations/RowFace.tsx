import type { ConversationSummary, TeammateTag } from '@spark-outpost/contracts';
import type { ChatFaceState } from '../brand/chat-face.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';

const DRAWN = 18;

interface RowFaceProps {
  chat: ConversationSummary;
  state: ChatFaceState;
  leader?: TeammateTag | null;
}

export function RowFace({ chat, state, leader = null }: RowFaceProps) {
  const face = chat.teammate?.face ?? leader?.face;
  if (!face) return null;
  return (
    <span className="rface" aria-hidden="true">
      <TeammateFace face={face} size={DRAWN} state={state === 'archived' ? 'idle' : state} />
    </span>
  );
}
