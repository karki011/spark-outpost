import type { ConversationSummary } from '@spark-outpost/contracts';
import { markedTitle } from '../conversations/thread-tree.ts';
import { AgentMark } from '../brand/ProviderMark.tsx';
import {
  HomeCard,
  HomeRow,
  HomeRows,
  Progress,
  Quiet,
  RowAction,
  RowsSkeleton,
  StatusLabel,
} from './HomeCards.tsx';
import type { ReviewItem } from './working-set-model.ts';
import type { RunItem } from './home-model.ts';

interface WorkingSetProps {
  running: readonly RunItem[];
  review: readonly ReviewItem[];
  loading: boolean;
  projectName: (chat: ConversationSummary) => string;
  onOpen: (chat: ConversationSummary) => void;
  onReview: (item: ReviewItem) => void;
}

function RunLabel({ item }: { item: RunItem }) {
  return (
    <span className="hrun">
      {item.provider && (
        <span className="hrun-b" aria-hidden="true">
          <AgentMark provider={item.provider} size={18} />
        </span>
      )}
      <StatusLabel word="Working" tone="run" />
    </span>
  );
}

function ReviewLabel({ item }: { item: ReviewItem }) {
  if (item.needsYou) return <StatusLabel word="Needs you" tone="warn" />;
  return <StatusLabel word={item.clean ? 'Ready' : 'Done'} tone="ok" />;
}

export function WorkingSet({ running, review, loading, ...props }: WorkingSetProps) {
  const empty = running.length === 0 && review.length === 0;
  return (
    <HomeCard id="home-working" title="Working set" className="home-set">
      {empty ? (
        loading ? (
          <RowsSkeleton />
        ) : (
          <Quiet>Nothing is running. Finished chats show here until you open them.</Quiet>
        )
      ) : (
        <HomeRows label="Working set">
          {running.map((item, index) => (
            <HomeRow
              key={item.chat.id}
              index={index}
              label={<RunLabel item={item} />}
              title={markedTitle(item.chat, true)}
              line={
                <>
                  <span className="pj">{props.projectName(item.chat)}</span>
                  {item.step}
                </>
              }
              trailing={
                <RowAction
                  label="Watch"
                  name={`Watch: ${item.chat.title}`}
                  onClick={() => props.onOpen(item.chat)}
                />
              }
            >
              <Progress percent={item.percent} />
            </HomeRow>
          ))}
          {review.map((item, index) => (
            <HomeRow
              key={item.chat.id}
              index={running.length + index}
              label={<ReviewLabel item={item} />}
              title={markedTitle(item.chat)}
              line={item.line}
              trailing={
                <RowAction
                  label="Review"
                  name={`Review: ${item.chat.title}`}
                  onClick={() => props.onReview(item)}
                />
              }
            />
          ))}
        </HomeRows>
      )}
    </HomeCard>
  );
}
