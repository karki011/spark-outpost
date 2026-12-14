import './spark-live.css';
import { useId, useState } from 'react';
import {
  TEAMMATE_STATE_LABELS,
  type TeammateState,
  type TeammateView,
  type TeammateWorkKind,
} from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import {
  BellIcon,
  CheckIcon,
  ClockIcon,
  CommentIcon,
  MinusIcon,
  ResumeIcon,
  SparkleIcon,
  WarnIcon,
  WorkflowIcon,
  XIcon,
} from '../ui/icons.tsx';
import {
  chipLine,
  moreWorkLine,
  needsYouLine,
  runningLabel,
  showsFound,
  shownWork,
  workLine,
} from './spark-live-model.ts';

function StateIcon({ state }: { state: TeammateState }) {
  if (state === 'needs_you') return <BellIcon />;
  if (state === 'working') return <ResumeIcon />;
  if (state === 'failed') return <XIcon />;
  if (state === 'done') return <CheckIcon className="spk-state-ic" />;
  return <MinusIcon />;
}

type PillSpark = Pick<TeammateView, 'state' | 'running' | 'foundSomething'>;

export function SparkStatePill({ spark }: { spark: PillSpark }) {
  return (
    <span
      className="spk-state-pill"
      data-state={spark.state}
      data-found={showsFound(spark) || undefined}
    >
      {showsFound(spark) ? <WarnIcon /> : <StateIcon state={spark.state} />}
      {chipLine(spark)}
    </span>
  );
}

export function SparkStateSaid({ spark }: { spark: Pick<TeammateView, 'id' | 'name' | 'state'> }) {
  const [heard, setHeard] = useState({ id: spark.id, state: spark.state, said: '' });
  if (heard.id !== spark.id) setHeard({ id: spark.id, state: spark.state, said: '' });
  else if (heard.state !== spark.state) {
    const said = `${spark.name}: ${TEAMMATE_STATE_LABELS[spark.state]}`;
    setHeard({ id: spark.id, state: spark.state, said });
  }
  return (
    <span className="sr-only spk-said" role="status">
      {heard.said}
    </span>
  );
}

function WorkIcon({ kind }: { kind: TeammateWorkKind }) {
  if (kind === 'chat') return <CommentIcon />;
  if (kind === 'job') return <SparkleIcon />;
  return kind === 'check' ? <ClockIcon /> : <WorkflowIcon />;
}

type NowSpark = Pick<TeammateView, 'name' | 'running' | 'needsYou' | 'workingIn'>;

export function SparkWorkingIn({ spark }: { spark: NowSpark }) {
  const titleId = useId();
  const work = shownWork(spark);
  const more = moreWorkLine(spark);
  return (
    <section className="spk-box" aria-labelledby={titleId}>
      <div className="spk-box-h">
        <h2 id={titleId}>Working in</h2>
        <span className="spk-box-meta">{runningLabel(spark.running)}</span>
      </div>
      {spark.needsYou > 0 && (
        <p className="spk-now-needs">
          <BellIcon /> {needsYouLine(spark.needsYou)}
        </p>
      )}
      {work.length === 0 ? (
        <p className="spk-hint">
          Nothing running. Chats, @ jobs, workflow steps and checks show here while {spark.name}{' '}
          works.
        </p>
      ) : (
        <ul className="spk-rows" aria-label={`Where ${spark.name} is working`}>
          {work.map((piece) => (
            <li key={piece.runId} className="spk-row">
              <span className="spk-row-icon">
                <WorkIcon kind={piece.kind} />
              </span>
              <span className="spk-row-text">
                <b>{piece.conversationTitle}</b>
                <small>{workLine(piece)}</small>
              </span>
              <button
                type="button"
                className="btn ghost sm spk-row-open"
                aria-label={`Open the chat ${piece.conversationTitle}`}
                onClick={() => requestChat(piece.conversationId)}
              >
                Open chat
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && <p className="spk-hint spk-now-more">{more}</p>}
    </section>
  );
}
