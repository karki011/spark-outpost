import { useId, useState } from 'react';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { useVoice } from '../spark/use-voice.ts';
import { ChevronIcon } from '../ui/icons.tsx';
import { BriefSection } from './BriefSection.tsx';
import { readBriefOpen, saveBriefOpen } from './home-session.ts';
import { useBrief } from './use-brief.ts';

interface HomeBriefProps {
  chats: readonly ConversationSummary[];
  flagged: number;
  now: number;
  onOpenChat: (chat: ConversationSummary) => void;
  onOpenId: (conversationId: string) => void;
  onTickets: (itemId: string | null) => void;
}

export function HomeBrief(props: HomeBriefProps) {
  const bodyId = useId();
  const [open, setOpen] = useState(readBriefOpen);
  const brief = useBrief({ writeOnOpen: true });
  const voice = useVoice();
  if (!brief.available) return null;
  const toggle = () => {
    saveBriefOpen(!open);
    setOpen(!open);
  };
  return (
    <section className="hbrief" data-open={open}>
      <h2 className="hbrief-h">
        <button
          type="button"
          className="hbrief-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          <ChevronIcon />
          Daily brief
        </button>
      </h2>
      {open && (
        <div id={bodyId}>
          <BriefSection brief={brief} voice={voice} {...props} />
        </div>
      )}
    </section>
  );
}
