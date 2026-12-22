import './chat-find.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { FindBar } from '../../ui/FindBar.tsx';
import { CHAT_FIND_MAX, type ChatFind } from './use-chat-find.ts';

export function ChatFindBar({ find }: { find: ChatFind }) {
  const { open, focusRequest } = find;
  const place = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const [answered, setAnswered] = useState(0);
  if (!open && answered !== focusRequest) setAnswered(focusRequest);

  useLayoutEffect(() => {
    if (!open) origin.current = null;
    if (!open || focusRequest === answered) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !place.current?.contains(active)) origin.current = active;
  }, [open, focusRequest, answered]);

  if (!open) return null;

  const close = () => {
    const bar = place.current;
    if (bar?.contains(document.activeElement)) {
      const back = origin.current?.isConnected
        ? origin.current
        : bar.closest('.main')?.querySelector<HTMLElement>('.composer textarea');
      back?.focus({ preventScroll: true });
    }
    find.close();
  };

  return (
    <div ref={place} className="chat-find">
      <FindBar
        label="Find in chat"
        text={find.text}
        found={find.found}
        searching={find.searching}
        maxLength={CHAT_FIND_MAX}
        focusRequest={focusRequest === answered ? 0 : focusRequest}
        onText={find.setText}
        onStep={find.step}
        onClose={close}
      />
    </div>
  );
}
