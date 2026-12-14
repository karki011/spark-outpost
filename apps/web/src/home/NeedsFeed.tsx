import type { ConversationSummary, TeammateView } from '@spark-outpost/contracts';
import { markedTitle } from '../conversations/thread-tree.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { HomeRow, HomeRows, StatusLabel, type StatusTone } from './HomeCards.tsx';
import { RowButtons, RowError } from './RowButtons.tsx';
import type { FeedRow, FeedSeverity } from './needs-model.ts';
import { needOwner } from './needs-owner.ts';

const TONE: Record<FeedSeverity, StatusTone> = { warn: 'warn', bad: 'bad', done: 'ok' };
const WORD: Record<FeedSeverity, string> = { warn: 'Waiting', bad: 'Failed', done: 'Finished' };

interface NeedsFeedProps {
  rows: readonly FeedRow[];
  sparks: readonly TeammateView[];
  onOpen: (chat: ConversationSummary) => void;
}

export function NeedsFeed({ rows, sparks, onOpen }: NeedsFeedProps) {
  return (
    <HomeRows label="Needs you">
      {rows.map((row, index) => {
        const { chat, action, sub } = row.item;
        const owner = needOwner(chat, sparks);
        return (
          <HomeRow
            key={chat.id}
            index={index}
            label={<StatusLabel word={WORD[row.severity]} tone={TONE[row.severity]} />}
            title={markedTitle(chat)}
            line={
              <>
                {owner && (
                  <span className="hrow-owner">
                    <TeammateFace face={owner.face} size={16} />
                    {owner.name} ·{' '}
                  </span>
                )}
                {sub} · <span title={row.ageTitle}>{row.age}</span>
              </>
            }
            trailing={<RowButtons chat={chat} label={action} onOpen={() => onOpen(chat)} />}
          >
            <RowError chatId={chat.id} />
          </HomeRow>
        );
      })}
    </HomeRows>
  );
}
