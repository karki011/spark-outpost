import type { ConversationSummary } from '@spark-outpost/contracts';
import type { ChatFaceState } from '../brand/chat-face.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';

const DRAWN = 18;

interface RowFaceProps {
  chat: ConversationSummary;
  state: ChatFaceState;
}

export function RowFace({ chat, state }: RowFaceProps) {
  if (!chat.teammate) return null;
  return (
    <span className="rface" aria-hidden="true">
      <TeammateFace
        face={chat.teammate.face}
        size={DRAWN}
        state={state === 'archived' ? 'idle' : state}
      />
    </span>
  );
}
