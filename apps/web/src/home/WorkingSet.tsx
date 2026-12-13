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
  return <StatusLabel word={item.word} tone={item.needsYou ? 'warn' : 'ok'} />;
}

export function WorkingSet({ running, review, loading, ...props }: WorkingSetProps) {
  const empty = running.length === 0 && review.length === 0;
  const urgent = review.filter((item) => item.needsYou);
  const later = review.filter((item) => !item.needsYou);
  const reviewRow = (item: ReviewItem, index: number) => (
    <HomeRow
      key={item.chat.id}
      index={index}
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
  );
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
          {urgent.map((item, index) => reviewRow(item, index))}
          {running.map((item, index) => (
            <HomeRow
              key={item.chat.id}
              index={urgent.length + index}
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
          {later.map((item, index) => reviewRow(item, urgent.length + running.length + index))}
        </HomeRows>
      )}
    </HomeCard>
  );
}
