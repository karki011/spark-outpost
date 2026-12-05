import '../session-palette.css';
import './chat-switcher.css';
import { useMemo } from 'react';
import { needsInput, type ConversationSummary } from '@spark-outpost/contracts';
import { useProjects } from '../../chat/project/use-chat-repos.ts';
import { SearchIcon } from '../../ui/icons.tsx';
import { Keys } from '../../ui/Keys.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { paletteEntry } from '../palette-model.ts';
import { SwitcherCards } from './SwitcherCards.tsx';
import { SHOWN_ROWS, showsCards, windowStart } from './switcher-model.ts';

const HELD = '⌘';
const NEXT_KEYS = [HELD, '`'] as const;
const NEEDS_KEYS = ['N'] as const;
const FIND_KEYS = ['K'] as const;
const RELEASE_KEYS = [HELD] as const;
const STAY_KEYS = ['Esc'] as const;

interface ChatSwitcherProps {
  chats: readonly ConversationSummary[];
  index: number;
  onPick: (index: number) => void;
  onFind: () => void;
  onClose: () => void;
}

export function ChatSwitcher({ chats, index, onPick, onFind, onClose }: ChatSwitcherProps) {
  const projects = useProjects();
  const projectNames = useMemo(
    () => new Map((projects.data ?? []).map((project) => [project.id, project.name])),
    [projects.data],
  );
  const start = windowStart(index, chats.length);
  const shown = chats.slice(start, start + SHOWN_ROWS);
  const after = chats.length - start - shown.length;
  const chosen = chats[index];
  const chosenEntry = chosen ? paletteEntry(chosen, projectNames) : null;
  const rowKeys = [`1–${shown.length}`];
  const someNeedYou = chats.some(needsInput);
  const cards = showsCards(chats.length);

  return (
    <div
      className={cards ? 'session-palette chat-switcher cards' : 'session-palette chat-switcher'}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sp-panel" role="dialog" aria-modal="true" aria-label="Switch chat">
        <p className="sr-only" role="status">
          {chosenEntry
            ? `${chosenEntry.chat.title}, ${chosenEntry.label}, ${index + 1} of ${chats.length}`
            : countLabel(chats.length, 'chat')}
        </p>
        {cards ? (
          <SwitcherCards chats={chats} index={index} projectNames={projectNames} onPick={onPick} />
        ) : (
          <div className="sp-list">
            {start > 0 && <p className="sw-more">{countLabel(start, 'earlier chat')}</p>}
            <ul role="listbox" aria-label="Chats, most recently used first">
              {shown.map((chat, row) => {
                const entry = paletteEntry(chat, projectNames);
                const at = start + row;
                const where = [entry.place, entry.agent].filter(Boolean).join(' · ');
                return (
                  <li
                    key={chat.id}
                    role="option"
                    aria-selected={at === index}
                    className={at === index ? 'sp-row sw-row act' : 'sp-row sw-row'}
                    data-tone={entry.state.tone}
                    onClick={() => onPick(at)}
                  >
                    <Keys keys={[String(row + 1)]} />
                    <span className="sp-dot" aria-hidden="true" />
                    <span className="sp-main">
                      <span className="sp-title">{chat.title}</span>
                      <span className="sp-where">{where}</span>
                    </span>
                    <span className="sp-side">
                      <span className="sp-state">{entry.label}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {after > 0 && (
              <p className="sw-more">
                {countLabel(after, 'more chat')} · keep pressing ` to scroll
              </p>
            )}
            <button type="button" className="sw-find" onClick={onFind}>
              <SearchIcon />
              <span>Find a session</span>
              <Keys keys={FIND_KEYS} />
            </button>
          </div>
        )}
        <p className="sp-foot sw-foot" aria-hidden="true">
          <Keys keys={NEXT_KEYS} /> next
          <Keys keys={rowKeys} /> {cards ? 'chat' : 'row'}
          {someNeedYou && (
            <>
              <Keys keys={NEEDS_KEYS} /> needs you
            </>
          )}
          <Keys keys={RELEASE_KEYS} /> release to open
          <Keys keys={STAY_KEYS} /> cancel
        </p>
      </div>
    </div>
  );
}
