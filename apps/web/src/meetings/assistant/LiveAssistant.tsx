import '../../ui/controls.css';
import { useEffect, useRef, useState } from 'react';
import type { AssistantAction, AssistantView } from '@spark-outpost/contracts';
import { ArrowUpIcon, ChevronIcon, EyeIcon, EyeOffIcon, XIcon } from '../../ui/icons.tsx';
import { LoadingBlob } from '../../ui/loading/LoadingBlob.tsx';
import { LiveElapsed } from '../../ui/LiveElapsed.tsx';
import { useAssistant, useAssistantDraft } from '../use-assistant.ts';
import { Answers, MeetingContext, Transcript } from './AssistantPages.tsx';
import { IslandOpacity } from './IslandOpacity.tsx';
import { Camera, ScreenCapture } from './ScreenCapture.tsx';
import './assistant.css';

type Props = { surface: 'phone' | 'desktop' | 'island'; meetingId?: string; onClose?: () => void };
type Tab = 'Assistant' | 'Transcript' | 'Context';
const tabs: Tab[] = ['Transcript', 'Assistant', 'Context'];
const modes = { listen: 'Listen only', assist: 'On demand', auto: 'Auto Q&A' };
const pauses = [
  [450, 'Quick'],
  [650, 'Natural'],
  [1200, 'Relaxed'],
  [2000, 'Long'],
] as const;

export function LiveAssistant(props: Props) {
  const session = useAssistant(props.meetingId);
  const { data, error, unread } = session;
  const unknown = data === undefined || unread;
  const hidden = props.surface !== 'phone' && (unknown || data?.phoneOnly === true);
  return (
    <section
      className={`mt-assist mt-assist-${props.surface}`}
      aria-label="Meeting assistant"
      data-hidden={hidden || undefined}
      data-in-place
    >
      {data ? (
        <Session key={data.id} {...props} {...session} data={data} />
      ) : (
        <>
          {props.onClose && (
            <button className="btn ghost sm" onClick={props.onClose}>
              Close
            </button>
          )}
          <div role={error ? 'alert' : 'status'}>
            {error ??
              (data === undefined ? (
                <LoadingBlob line="Opening meeting…" />
              ) : (
                'No recording in progress.'
              ))}
          </div>
        </>
      )}
    </section>
  );
}

function Session({
  surface,
  onClose,
  data,
  error,
  unread,
  pending,
  act,
}: Props & ReturnType<typeof useAssistant> & { data: AssistantView }) {
  const [page, setPage] = useState<Tab | 'Mode' | 'Pause' | 'Screen' | 'Stop'>('Assistant');
  const [draft, setDraft] = useAssistantDraft(data.id);
  const [asks, setAsks] = useState(0);
  const [askedScreen, setAskedScreen] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const phone = surface === 'phone';
  const island = surface === 'island';
  const desktop = surface === 'desktop';
  const hidden = (data.phoneOnly || unread) && !phone;
  const disabled = pending || data.busy;
  const listening = data.mode === 'listen';
  const showTabs = !hidden && page !== 'Stop' && page !== 'Screen';
  const waiting = data.screenRequest?.state === 'waiting' ? data.screenRequest.requestId : null;
  const request = phone ? null : waiting;
  const latestRequest = useRef(request);
  useEffect(() => {
    latestRequest.current = request;
  });
  const send = (action: AssistantAction) => act(action).catch(() => undefined);
  function ask(question: string, intent: 'preset' | 'ask' | 'reply' = 'preset') {
    if (disabled || listening || (intent !== 'reply' && !question.trim())) return;
    setPage('Assistant');
    setAsks((count) => count + 1);
    const requestId = crypto.randomUUID();
    void act(
      intent === 'reply'
        ? { kind: 'suggestReply', guidance: question.trim(), requestId }
        : { kind: 'ask', question: question.trim(), requestId },
    )
      .then(() => {
        if (intent !== 'preset') setDraft((current) => (current === question ? '' : current));
      })
      .catch(() => undefined);
  }
  function requestScreen() {
    const requestId = crypto.randomUUID();
    setAskedScreen(requestId);
    void send({ kind: 'requestScreen', requestId });
  }
  function openScreen() {
    setReviewing(request);
    setPage('Screen');
  }
  const unanswered =
    data.screenRequest?.requestId === askedScreen && data.screenRequest?.state === 'declined';
  function finish(added: boolean) {
    const requestId = (added && latestRequest.current) || reviewing;
    if (requestId) void send({ kind: 'dismissScreen', requestId, added });
    setPage(added && !desktop ? 'Context' : 'Assistant');
  }
  const modeControl = (
    <button
      className={`btn xs ${data.mode === 'auto' ? 'soft' : 'line'}`}
      aria-expanded={page === 'Mode'}
      onClick={() => setPage(page === 'Mode' ? 'Assistant' : 'Mode')}
    >
      {modes[data.mode]}
      <ChevronIcon />
    </button>
  );
  return (
    <>
      <div className="mt-assist-row">
        {desktop ? (
          showTabs && modeControl
        ) : (
          <div className="mt-assist-recording">
            Recording <LiveElapsed since={Date.parse(data.startedAt)} />
          </div>
        )}
        {island && <IslandOpacity />}
        {!phone && (
          <button
            className="btn ghost xs"
            aria-label="Phone only"
            title={data.phoneOnly ? 'Show on this computer' : 'Show assistant on phone only'}
            aria-pressed={data.phoneOnly}
            disabled={pending || unread}
            onClick={() => void send({ kind: 'configure', phoneOnly: !data.phoneOnly })}
          >
            {data.phoneOnly ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
        {!desktop && page !== 'Stop' && page !== 'Screen' && (
          <button className="btn xs ghost mt-assist-stop" onClick={() => setPage('Stop')}>
            Stop
          </button>
        )}
        {onClose && (
          <button
            className="btn ghost xs"
            aria-label={island ? 'Collapse assistant' : 'Close assistant'}
            onClick={onClose}
          >
            {island ? <ChevronIcon /> : <XIcon />}
          </button>
        )}
      </div>
      {!desktop && showTabs && (
        <>
          <div className="mt-assist-row">
            <strong className="mt-assist-title" title={data.title}>
              {data.title || 'Meeting'}
            </strong>
            {modeControl}
          </div>
          <div className="mt-assist-row mt-assist-tabs">
            {tabs.map((tab) => (
              <button
                className="btn ghost sm"
                key={tab}
                aria-pressed={page === tab}
                onClick={() => setPage(tab)}
              >
                {tab}
                {tab === 'Context' && data.files.length > 0 && ` · ${data.files.length}`}
              </button>
            ))}
          </div>
        </>
      )}
      {request && page !== 'Screen' && page !== 'Stop' && (
        <div className="mt-assist-row mt-assist-request">
          <span>Phone requested a screenshot</span>
          <button
            className="btn ghost xs"
            disabled={pending}
            onClick={() => void send({ kind: 'dismissScreen', requestId: request, added: false })}
          >
            Dismiss
          </button>
          <button className="btn soft xs" onClick={openScreen}>
            Review
          </button>
        </div>
      )}
      {page === 'Stop' ? (
        <div className="mt-assist-scroll">
          <p>Stop recording this meeting?</p>
          <div className="mt-assist-row">
            <button className="btn sm ghost" onClick={() => setPage('Assistant')}>
              Keep recording
            </button>
            <button
              className="btn sm line mt-assist-stop"
              disabled={pending}
              onClick={() => void send({ kind: 'stop' })}
            >
              Stop recording
            </button>
          </div>
        </div>
      ) : page === 'Screen' && !phone ? (
        <ScreenCapture id={data.id} finish={finish} />
      ) : hidden ? (
        <div className="mt-assist-note">
          {data.phoneOnly
            ? 'Live assistant hidden here. Open the meeting on a paired phone or use the eye button to show it here. Other windows may still be visible when sharing your screen.'
            : 'Live assistant hidden until Spark can read this meeting again.'}
        </div>
      ) : page === 'Mode' ? (
        <div className="mt-assist-scroll">
          <strong>When to help</strong>
          <p>
            Auto Q&A suggests answers after a pause. On demand waits until you ask. Listen only
            keeps transcribing.
          </p>
          {(['listen', 'assist', 'auto'] as const).map((mode) => (
            <button
              className="btn ghost sm mt-assist-choice"
              key={mode}
              aria-pressed={data.mode === mode}
              disabled={pending}
              onClick={() => {
                void send({ kind: 'configure', mode });
                setPage(mode === 'listen' && !desktop ? 'Transcript' : 'Assistant');
              }}
            >
              {modes[mode]}
            </button>
          ))}
        </div>
      ) : page === 'Pause' ? (
        <div className="mt-assist-scroll">
          <div className="mt-assist-row">
            <strong>Wait after the speaker stops</strong>
            <button
              className="btn ghost xs"
              aria-label="Close pause settings"
              onClick={() => setPage('Assistant')}
            >
              <XIcon />
            </button>
          </div>
          <p>If they continue, the timer starts over.</p>
          {pauses.map(([pauseMs, label]) => (
            <button
              className="btn ghost sm mt-assist-choice"
              key={pauseMs}
              aria-pressed={data.pauseMs === pauseMs}
              disabled={pending}
              onClick={() => {
                void send({ kind: 'configure', pauseMs });
                setPage('Assistant');
              }}
            >
              {label} · {pauseMs / 1000} s
            </button>
          ))}
        </div>
      ) : page === 'Context' ? (
        <MeetingContext data={data} />
      ) : page === 'Transcript' ? (
        <Transcript data={data} island={island} />
      ) : (
        <Answers data={data} asks={asks} disabled={disabled || listening} ask={ask} />
      )}
      {unanswered && (
        <div className="mt-assist-note" role="status">
          No screenshot was added. Ask again if you still need it.
        </div>
      )}
      {(error || (!hidden && data.error)) && <div role="alert">{error ?? data.error}</div>}
      {showTabs && page !== 'Mode' && page !== 'Pause' && !listening && (
        <>
          <div className="mt-assist-row mt-assist-actions">
            {data.mode === 'auto' ? (
              <button className="btn line xs" onClick={() => setPage('Pause')}>
                Pause · {data.pauseMs / 1000} s
              </button>
            ) : (
              <button
                className="btn line xs"
                disabled={disabled}
                onClick={() => ask('Suggest a follow-up question based on the latest discussion.')}
              >
                Follow up
              </button>
            )}
            <button
              className="btn line xs"
              disabled={disabled}
              onClick={() => ask('Catch me up on the discussion and decisions so far.')}
            >
              Catch up
            </button>
            <button
              className="btn line xs"
              disabled={pending || (phone && waiting !== null)}
              title={phone ? 'Ask for a screenshot on your computer' : 'Preview a screenshot'}
              onClick={() => (phone ? requestScreen() : openScreen())}
            >
              <Camera />
              {phone && waiting ? 'Requested' : 'Screen'}
            </button>
          </div>
          <form
            className="mt-assist-row"
            onSubmit={(e) => {
              e.preventDefault();
              ask(draft, 'ask');
            }}
          >
            <input
              className="inp"
              aria-label="Ask about this meeting"
              placeholder="Ask or guide a reply…"
              maxLength={4000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            {data.busy ? (
              <button
                key="cancel"
                type="button"
                className="btn line sm"
                disabled={pending}
                onClick={() => void send({ kind: 'cancel' })}
              >
                Cancel
              </button>
            ) : (
              <>
                <button
                  className="btn soft sm"
                  type="button"
                  disabled={pending}
                  onClick={() => ask(draft, 'reply')}
                >
                  Suggest a reply
                </button>
                {draft.trim() && (
                  <button
                    type="submit"
                    className="btn primary sm"
                    disabled={pending}
                    aria-label="Ask"
                  >
                    <ArrowUpIcon />
                  </button>
                )}
              </>
            )}
          </form>
        </>
      )}
    </>
  );
}
