import { useLayoutEffect, useRef } from 'react';
import {
  MEETING_SPEAKER_LABELS,
  type AssistantView,
  type MeetingLiveWords,
} from '@spark-outpost/contracts';
import { openMeetingNotes } from '../../calendar/use-island-calendar.ts';
import { ArrowDownIcon, ArrowUpIcon, FileIcon, SparkleIcon } from '../../ui/icons.tsx';
import { formatOffset } from '../meeting-format.ts';
import '../../voice/paper.css';

function Spoken({ line }: { line: MeetingLiveWords }) {
  return (
    <div className="mt-assist-spoken">
      <div className="mt-assist-meta">
        {MEETING_SPEAKER_LABELS[line.speaker]} <span>{formatOffset(line.startMs)}</span>
      </div>
      <p>{line.text}</p>
    </div>
  );
}

export function Transcript({ data, island }: { data: AssistantView; island: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const last = data.lines.at(-1);
  const words = data.words.map((word) => word.text).join('');
  useLayoutEffect(() => {
    const element = viewport.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [last?.seq, words]);
  return (
    <>
      <div
        className="mt-assist-scroll"
        ref={viewport}
        onScroll={({ currentTarget: el }) => {
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {!last && !words && <p className="mt-assist-note">Waiting for speech…</p>}
        {data.lines.map((line) => (
          <Spoken line={line} key={line.seq} />
        ))}
        {data.words.map((line) => (
          <Spoken line={line} key={line.speaker} />
        ))}
      </div>
      {island && (
        <button className="btn ghost xs" onClick={() => openMeetingNotes(data.id)}>
          Open full transcript
        </button>
      )}
    </>
  );
}

export function MeetingContext({ data }: { data: AssistantView }) {
  return (
    <div className="mt-assist-scroll">
      <strong>Meeting goal</strong>
      <p>{data.goal || 'No goal added.'}</p>
      {data.userNotes && (
        <>
          <strong>Your notes</strong>
          <p>{data.userNotes}</p>
        </>
      )}
      {data.files.map((file) => (
        <div key={file.id} className="mt-assist-file">
          <FileIcon />
          {file.name}
        </div>
      ))}
      <div className="mt-assist-note">
        Edit the goal, notes and files in the meeting’s Context pane on your computer.
      </div>
    </div>
  );
}

function Reply({ text }: { text: string }) {
  return (
    <div className="spark-paper mt-assist-answer">
      <div className="mt-assist-meta">
        <SparkleIcon />
        Suggested answer
      </div>
      <p>{text}</p>
    </div>
  );
}

export function Answers({
  data,
  ask,
  disabled,
  asks,
}: {
  data: AssistantView;
  asks: number;
  ask: (question: string) => void;
  disabled: boolean;
}) {
  const latest = data.entries.at(-1);
  const line = data.words.at(-1) ?? data.lines.at(-1);
  const viewport = useRef<HTMLDivElement>(null);
  const atTop = useRef(true);
  useLayoutEffect(() => {
    atTop.current = true;
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [asks]);
  useLayoutEffect(() => {
    if (viewport.current && atTop.current) viewport.current.scrollTop = 0;
  }, [latest?.id, data.busy]);
  return (
    <div
      ref={viewport}
      className="mt-assist-scroll"
      onScroll={({ currentTarget }) => {
        atTop.current = currentTarget.scrollTop < 24;
      }}
    >
      {(!latest || data.busy) && line && <Spoken line={line} />}
      {data.busy ? (
        data.partial ? (
          <Reply text={data.partial} />
        ) : (
          <div role="status" className="mt-assist-note">
            Preparing an answer…
          </div>
        )
      ) : (
        !latest && (
          <div className="mt-assist-note">
            {data.mode === 'auto'
              ? 'Listening for the full question…'
              : data.mode === 'listen'
                ? 'Switch to On demand or Auto Q&A for suggestions.'
                : 'Ask a question or choose Suggest a reply.'}
          </div>
        )
      )}
      {data.entries.toReversed().map((entry, index) => (
        <article key={entry.id}>
          <div className="mt-assist-meta">
            {entry.id.startsWith('auto:')
              ? MEETING_SPEAKER_LABELS.others
              : index === 0 && !data.busy
                ? 'Question'
                : 'Earlier question'}{' '}
            <span>
              {formatOffset(Math.max(0, Date.parse(entry.createdAt) - Date.parse(data.startedAt)))}
            </span>
          </div>
          <p className="mt-assist-question">{entry.question}</p>
          <Reply text={entry.answer} />
          {index === 0 && !data.busy && data.mode !== 'listen' && (
            <div className="mt-assist-row">
              <button
                className="btn ghost xs"
                disabled={disabled}
                onClick={() => ask('Shorten your last answer.')}
              >
                Shorter <ArrowUpIcon />
              </button>
              <button
                className="btn ghost xs"
                disabled={disabled}
                onClick={() => ask('Give me more detail on your last answer.')}
              >
                More detail <ArrowDownIcon />
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
