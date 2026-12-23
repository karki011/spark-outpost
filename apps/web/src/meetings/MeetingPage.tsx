import { LiveAssistant } from './assistant/LiveAssistant.tsx';
import './meetings.css';
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Meeting, MeetingDetail } from '@spark-outpost/contracts';
import { LiveElapsed } from '../ui/LiveElapsed.tsx';
import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';
import { PanelResizer } from '../ui/PanelResizer.tsx';
import { useStoredPanelWidth, type PanelWidthLimits } from '../ui/panel-width.ts';
import { ContextPane } from './ContextPane.tsx';
import { MeetingAsk } from './MeetingAsk.tsx';
import { MeetingActions } from './MeetingActions.tsx';
import { MeetingTitle } from './MeetingTitle.tsx';
import { NotesPane } from './NotesPane.tsx';
import { TranscriptPane } from './TranscriptPane.tsx';
import { formatStarted, lengthLabel, sourceLabel } from './meeting-format.ts';
import { useLiveView } from './use-assistant.ts';
import { useMeeting, useMeetingStatus } from './use-meetings.ts';

type PaneId = 'notes' | 'transcript' | 'context';

const ASK_WIDTH: PanelWidthLimits = {
  key: 'spark-outpost.meetings.ask.width',
  min: 300,
  max: 720,
  fallback: 380,
};

interface MeetingPageProps {
  id: string;
  onStartChat: (meeting: Meeting, notesMarkdown: string) => void;
  onDeleted?: (() => void) | undefined;
  onOpenChat?: ((id: string) => void) | undefined;
}

function MetaLine({ meeting }: { meeting: Meeting }) {
  const recording = meeting.state === 'recording';
  return (
    <p className="mt-meta">
      <span>{formatStarted(meeting.startedAt)}</span>
      <span>
        {recording ? <LiveElapsed since={Date.parse(meeting.startedAt)} /> : lengthLabel(meeting)}
      </span>
      <span>{sourceLabel(meeting)}</span>
      {recording && (
        <span className="mt-live">
          <span className="mt-dot" aria-hidden="true" />
          Recording
        </span>
      )}
      {meeting.state === 'interrupted' && <span>Ended by restart</span>}
    </p>
  );
}

function PageTabs({
  base,
  detail,
  active,
  onChange,
}: {
  base: string;
  detail: MeetingDetail;
  active: PaneId;
  onChange: (pane: PaneId) => void;
}) {
  const tabs = useRef<Record<PaneId, HTMLButtonElement | null>>({
    notes: null,
    transcript: null,
    context: null,
  });
  const items: { id: PaneId; label: string; count: number | null }[] = [
    { id: 'notes', label: 'Notes', count: null },
    { id: 'transcript', label: 'Transcript', count: detail.meeting.lineCount },
    { id: 'context', label: 'Context', count: detail.attachments.length },
  ];

  function move(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = items[(index + step + items.length) % items.length];
    if (!next) return;
    onChange(next.id);
    tabs.current[next.id]?.focus();
  }

  return (
    <div className="mt-tabs" role="tablist" aria-label="Meeting sections">
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(element) => {
            tabs.current[item.id] = element;
          }}
          type="button"
          role="tab"
          id={`${base}-${item.id}`}
          aria-selected={active === item.id}
          aria-controls={`${base}-panel`}
          tabIndex={active === item.id ? 0 : -1}
          className="mt-tab-button"
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => move(event, index)}
        >
          {item.label}
          {item.count !== null && item.count > 0 && <span className="mt-count">{item.count}</span>}
        </button>
      ))}
    </div>
  );
}

function MeetingView({ id, onStartChat, onDeleted, onOpenChat }: MeetingPageProps) {
  const query = useMeeting(id);
  const [picked, setPane] = useState<PaneId | null>(null);
  const base = useId();
  const detail = query.data;
  const pane = picked ?? (detail?.meeting.state === 'recording' ? 'transcript' : 'notes');

  if (!detail) {
    return query.isError ? (
      <p className="mt-hint" role="alert">
        Couldn’t open this meeting. {query.error.message}
      </p>
    ) : (
      <LoadingBlob size="md" className="mt-loading" line="Opening meeting…" />
    );
  }

  return (
    <div className="mt-with-ask">
      <article className="mt-page" aria-label={detail.meeting.title}>
        <header className="mt-page-head">
          <MeetingTitle meeting={detail.meeting} />
          <MetaLine meeting={detail.meeting} />
          <MeetingActions detail={detail} onStartChat={onStartChat} onDeleted={onDeleted} />
        </header>
        <PageTabs base={base} detail={detail} active={pane} onChange={setPane} />
        <div
          className="mt-pane"
          role="tabpanel"
          id={`${base}-panel`}
          aria-labelledby={`${base}-${pane}`}
        >
          {pane === 'notes' && <NotesPane detail={detail} />}
          {pane === 'transcript' && <TranscriptPane meeting={detail.meeting} />}
          {pane === 'context' && <ContextPane detail={detail} />}
        </div>
      </article>
      <AskDock meeting={detail.meeting} onOpenChat={onOpenChat} />
    </div>
  );
}

function AskDock({
  meeting,
  onOpenChat,
}: {
  meeting: Meeting;
  onOpenChat: ((id: string) => void) | undefined;
}) {
  const [chat, setChat] = useState(false);
  const live = meeting.state === 'recording';
  const privacy = useLiveView(meeting.id, live && chat);
  const showChat = chat && (!live || privacy.data?.phoneOnly === false);
  const asked = useMeetingStatus().data?.screenRequested === true;
  const [width, setWidth] = useStoredPanelWidth(ASK_WIDTH);
  const shown = { '--mt-ask-w': `${width ?? ASK_WIDTH.fallback}px` } as CSSProperties;
  return (
    <aside className="mt-ask-dock" aria-label="Meeting assistant" style={shown}>
      <PanelResizer
        className="mt-ask-resize"
        label="Resize: Ask about this meeting"
        panelSelector=".mt-ask-dock"
        variable="--mt-ask-w"
        cap="--mt-ask-cap"
        side="left"
        limits={ASK_WIDTH}
        width={width}
        onWidth={setWidth}
      />
      {live && (
        <div className="mt-live-switch">
          {['Live assistant', 'Meeting chat'].map((name, i) => (
            <button
              key={name}
              className="btn ghost sm"
              aria-pressed={showChat === Boolean(i)}
              onClick={() => setChat(Boolean(i))}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {live && showChat && asked && (
        <div className="mt-live-switch" role="status">
          <button type="button" className="btn soft sm" onClick={() => setChat(false)}>
            Phone requested a screenshot. Review
          </button>
        </div>
      )}
      {live && !showChat ? (
        <LiveAssistant surface="desktop" meetingId={meeting.id} />
      ) : (
        <MeetingAsk meeting={meeting} onOpenChat={onOpenChat} />
      )}
    </aside>
  );
}

export function MeetingPage(props: MeetingPageProps) {
  return <MeetingView key={props.id} {...props} />;
}
