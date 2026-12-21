import { useNavigation } from '../app/navigation/navigation-context.ts';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { SidebarCollapseButton, useSidebarLayout } from './sidebar-layout.tsx';
import { LookoutRow } from './LookoutRow.tsx';
import { TeammateFilter } from './TeammateFilter.tsx';
import type { Attention } from './row-state.ts';
import { AttentionCard } from './AttentionCard.tsx';
import type { RefObject } from 'react';
import { SearchIcon, StrokeIcon, XIcon } from '../ui/icons.tsx';
import { keysText, NEW_CHAT_KEYS, SEARCH_KEYS } from '../ui/Keys.tsx';
import { useTooltip } from '../ui/Tooltip.tsx';
import { hasModifier, MAC } from '../ui/shortcuts.ts';
export type SidebarTab = 'active' | 'history';

export const LIST_PANEL_ID = 'chat-list-panel';
export const SEARCH_DELAY_MS = 180;

export function NewChatIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
      <path d="M13 9v6M10 12h6" />
    </svg>
  );
}

const NEW_CHAT_HINT = keysText(NEW_CHAT_KEYS);

export function isNewChatShortcut(event: globalThis.KeyboardEvent): boolean {
  return (
    hasModifier(event) && !event.altKey && event.key.toLowerCase() === (event.shiftKey ? 'o' : 'n')
  );
}

function NewThreadButton({ onNew }: { onNew: () => void }) {
  return (
    <button
      type="button"
      className="icon-btn side-compose"
      aria-label="New chat"
      aria-keyshortcuts={
        sparkDesktop() ? (MAC ? 'Meta+N' : 'Control+N') : MAC ? 'Meta+Shift+O' : 'Control+Shift+O'
      }
      title={`New chat (${NEW_CHAT_HINT})`}
      onClick={onNew}
    >
      <StrokeIcon path="M12 4H6Q3 4 3 7V18Q3 21 6 21H17Q20 21 20 18V12M10 14L11 10L19 2L22 5L14 13Z" />
    </button>
  );
}

function SessionsButton({ onSearch }: { onSearch: () => void }) {
  const { ticketsWaiting, ticketNotices, githubUpdates, pins, destinations } = useNavigation();
  const tickets = !pins.includes('tickets') ? ticketsWaiting + ticketNotices : 0;
  const github =
    githubUpdates && !pins.includes('github') && destinations.some((d) => d.id === 'github');
  const updates = [tickets && tickets + ' ticket updates', github && 'New pull request activity']
    .filter(Boolean)
    .join(', ');
  const label = updates ? `Search & commands · ${updates}` : 'Search & commands';
  const { triggerProps, tooltip } = useTooltip(label, { keys: SEARCH_KEYS });
  return (
    <>
      <button
        type="button"
        className="icon-btn side-commands"
        aria-label={label}
        aria-haspopup="dialog"
        aria-keyshortcuts={MAC ? 'Meta+K' : 'Control+K'}
        {...triggerProps}
        onClick={onSearch}
      >
        <SearchIcon />
        {updates && <span className="activity-dot" aria-hidden="true" />}
      </button>
      {tooltip}
    </>
  );
}
interface SearchBoxProps {
  value: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
}

function SearchBox({ value, inputRef, onChange }: SearchBoxProps) {
  return (
    <label className="search">
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={inputRef}
        type="search"
        value={value}
        placeholder="Search"
        aria-label="Search chats"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation();
            onChange('');
          }
        }}
      />
      {value ? (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
        >
          <XIcon />
        </button>
      ) : null}
    </label>
  );
}

interface NavigationProps {
  startNew: () => void;
  commands: () => void;
  allThreads: boolean;
  count: number;
  onLookout: () => void;
  showFilters: boolean;
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  setSearch: (query: string) => void;
  waiting: Attention;
  onJump: (chat: ConversationSummary) => void;
}
export function SidebarNavigation({
  startNew,
  commands,
  allThreads,
  count,
  onLookout,
  showFilters,
  search,
  searchRef,
  setSearch,
  waiting,
  onJump,
}: NavigationProps) {
  const phone = useSidebarLayout()?.narrow;
  const { pickCamp } = useNavigation();
  return (
    <>
      <div className="side-actions">
        <button type="button" className="btn workspace-action side-new" onClick={pickCamp}>
          <StrokeIcon path="M12 4v16M4 12h16" />
          Start chat in…
        </button>
        {!phone && <NewThreadButton onNew={startNew} />}
        <SessionsButton onSearch={commands} />
        <SidebarCollapseButton />
      </div>
      <LookoutRow open={allThreads} count={count} onOpen={onLookout} />
      {showFilters && (
        <>
          <SearchBox value={search} inputRef={searchRef} onChange={setSearch} />
          <TeammateFilter search={search} onSearch={setSearch} />
        </>
      )}
      <AttentionCard waiting={waiting} onJump={onJump} />
    </>
  );
}
export function HistoryButton({
  listing,
  onToggle,
}: {
  listing: SidebarTab;
  onToggle: () => void;
}) {
  return (
    <button
      className="btn workspace-action"
      type="button"
      aria-controls={LIST_PANEL_ID}
      aria-pressed={listing === 'history'}
      onClick={onToggle}
    >
      <StrokeIcon path="M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 6V12L16 14" />
      {listing === 'history' ? 'Back to active chats' : 'History'}
    </button>
  );
}
