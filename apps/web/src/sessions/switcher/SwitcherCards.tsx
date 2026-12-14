import { Firefly } from '../../brand/ActivityMark.tsx';
import { useEffect, useRef } from 'react';
import type { ConversationSummary } from '@spark-outpost/contracts';
import type { RowTone } from '../../conversations/row-state.ts';
import { CheckIcon, ClockIcon, TerminalIcon, WarnIcon } from '../../ui/icons.tsx';
import { Keys } from '../../ui/Keys.tsx';
import { paletteEntry, type PaletteEntry } from '../palette-model.ts';
import { isTerminalSession, lineText, type LinePart } from '../session-line.ts';
import { useSessionLine } from '../use-session-line.ts';

const ACTIVITY_PARTS: readonly LinePart[] = ['step', 'steps'];

function ToneIcon({ tone, terminal }: { tone: RowTone; terminal: boolean }) {
  if (tone === 'running') return <Firefly />;
  if (tone === 'done') return <CheckIcon className="sw-icon" />;
  if (tone === 'idle') return terminal ? <TerminalIcon /> : <ClockIcon />;
  return <WarnIcon />;
}

interface CardProps {
  entry: PaletteEntry;
  at: number;
  active: boolean;
  onPick: (index: number) => void;
}

function SwitcherCard({ entry, at, active, onPick }: CardProps) {
  const { chat, state } = entry;
  const activity = lineText(useSessionLine(chat), ACTIVITY_PARTS);
  const where = [entry.place, entry.agent].filter(Boolean).join(' · ');
  const card = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) card.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  return (
    <li
      ref={card}
      role="option"
      aria-selected={active}
      className={active ? 'sp-row sw-card act' : 'sp-row sw-card'}
      data-tone={state.tone}
      onClick={() => onPick(at)}
    >
      <span className="sw-strip">
        <ToneIcon tone={state.tone} terminal={isTerminalSession(chat)} />
        <span className="sp-state">{entry.label}</span>
        <Keys keys={[String(at + 1)]} />
      </span>
      <span className="sp-title">{chat.title}</span>
      <span className="sp-where">{activity && activity !== entry.label ? activity : where}</span>
    </li>
  );
}

interface SwitcherCardsProps {
  chats: readonly ConversationSummary[];
  index: number;
  projectNames: ReadonlyMap<string, string>;
  onPick: (index: number) => void;
}

export function SwitcherCards({ chats, index, projectNames, onPick }: SwitcherCardsProps) {
  return (
    <ul className="sw-cards" role="listbox" aria-label="Chats, most recently used first">
      {chats.map((chat, at) => (
        <SwitcherCard
          key={chat.id}
          entry={paletteEntry(chat, projectNames)}
          at={at}
          active={at === index}
          onPick={onPick}
        />
      ))}
    </ul>
  );
}
