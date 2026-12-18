import { useState, type ReactNode } from 'react';
import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { paletteEntry } from '../sessions/palette-model.ts';
import { keepInSummary } from './row-mark.ts';
import { PINNED } from './sidebar-order.ts';
import { ChatRows } from './ChatRows.tsx';
import { FoldSection } from './FoldSection.tsx';
import type { SidebarFolds } from './use-sidebar-folds.ts';

const groupOptions = [
  { id: 'camp', label: 'Camps' },
  { id: 'recent', label: 'Recent' },
  { id: 'provider', label: 'Providers' },
];

export function GroupSessions({
  value,
  onGroup,
  onFilter,
  filtering,
}: {
  value: string;
  onGroup: (value: string) => void;
  onFilter: () => void;
  filtering: boolean;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="group-sessions">
      <ChoicePicker
        label="Group sessions"
        choices={groupOptions}
        value={value}
        onChange={onGroup}
        actions={[
          { id: 'filter', label: filtering ? 'Close filters' : 'Filter chats', onSelect: onFilter },
        ]}
      />
      <button
        type="button"
        className="btn sm ghost edit-sidebar"
        aria-pressed={editing}
        aria-label={editing ? 'Finish editing sidebar' : 'Edit sidebar'}
        onClick={() => setEditing(!editing)}
      >
        {editing ? 'Done' : 'Edit'}
      </button>
    </div>
  );
}

interface FlatProps {
  chats: ConversationSummary[];
  group: string;
  keep: readonly string[];
  searching: boolean;
  search: string;
  hasOtherRows: boolean;
  projects: ReadonlyMap<string, Project>;
  folds: SidebarFolds;
  renderRow: (chat: ConversationSummary, sortable: boolean, index: number) => ReactNode;
}
export function FlatSessions({
  chats,
  group,
  projects,
  folds,
  renderRow,
  keep,
  searching,
  search,
  hasOtherRows,
}: FlatProps) {
  const names = new Map(Array.from(projects, ([id, project]) => [id, project.name]));
  const ordered = chats
    .filter((chat) => !chat.archivedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!ordered.length && !hasOtherRows) {
    return (
      <p className="pempty wide">
        {searching
          ? `No active chats match “${search.trim()}”.`
          : 'No active chats. Start one with New chat.'}
      </p>
    );
  }
  const sections = new Map<string, ConversationSummary[]>();
  for (const chat of ordered) {
    const label =
      group === 'provider' ? paletteEntry(chat, names).agent || 'No provider' : 'Recent';
    const bucket = sections.get(label);
    if (bucket) bucket.push(chat);
    else sections.set(label, [chat]);
  }
  return Array.from(sections, ([name, rows]) => {
    const id = 'flat:' + name;
    const expanded = !folds.isOpen('expand:' + id);
    const shown =
      group === 'provider' && !expanded && !searching
        ? rows.filter((row, index) => index < 2 || keepInSummary(row, keep))
        : rows;
    const list = (
      <ChatRows
        key={id}
        id={id}
        chats={shown}
        sortable={false}
        renderRow={(chat, index) => renderRow(chat, false, index)}
      />
    );
    if (group === 'recent') return list;
    return (
      <FoldSection
        key={id}
        label={name}
        open={searching || folds.isOpen(id)}
        onToggle={() => folds.toggle(id)}
      >
        {list}
        {(shown.length < rows.length || (!searching && expanded && rows.length > 2)) && (
          <button
            type="button"
            className="btn sm ghost"
            aria-expanded={expanded}
            onClick={() => folds.toggle('expand:' + id)}
          >
            {expanded ? 'Show fewer' : 'Show ' + (rows.length - shown.length) + ' more'}
          </button>
        )}
      </FoldSection>
    );
  });
}

export function PinnedChats({
  chats,
  renderRow,
  enabled = false,
}: Pick<FlatProps, 'chats' | 'renderRow'> & { enabled?: boolean }) {
  if (!chats.length) return null;
  return (
    <section className="pinned-chats" aria-label="Pinned chats">
      <div className="sec">Pinned</div>
      <ChatRows
        id={PINNED}
        chats={chats}
        sortable={enabled}
        renderRow={(chat, index) => renderRow(chat, enabled, index)}
      />
    </section>
  );
}
