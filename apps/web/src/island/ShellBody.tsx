import { PilotControls } from './PilotControls.tsx';
import { useSpeechSeeds } from '../voice/speech-seed.tsx';
import { LiveAssistant } from '../meetings/assistant/LiveAssistant.tsx';
import { useState, type RefObject } from 'react';
import type { CalendarLine } from '../calendar/island-calendar.ts';
import type { IslandCalendar } from '../calendar/use-island-calendar.ts';
import type { ConversationDetail, Project } from '@spark-outpost/contracts';
import type { ScoutMood } from '../brand/BlobScout.tsx';
import type { IslandGeometry, IslandSize } from '../desktop/desktop-bridge.ts';
import type { Voice } from '../spark/voice.ts';
import { AskSpark } from './AskSpark.tsx';
import { CardView } from './CardView.tsx';
import type { Decided } from './use-decide.ts';
import { XIcon } from '../ui/icons.tsx';
import type { Card, IslandView, Panel } from './island-model.ts';
import { IslandHome, type HomeBundle } from './IslandHome.tsx';
import { IslandRecording } from './IslandRecording.tsx';
import { RestStrip, type StripData } from './RestStrip.tsx';
import { IslandBar, PANEL_ORDER, type BarActions, type BarCounts } from './PanelTabs.tsx';
import { QuickChat, type Compose, type FollowUp, type QuickDraft } from './QuickChat.tsx';
import { SparkTiles, type SparkTileActions } from './SparkTiles.tsx';
import type { Grab } from './use-island-drop.ts';
import { chatAgent } from './use-island-data.ts';
import type { AskSession } from './use-ask-session.ts';
import { SpeechScreen } from '../voice/SpeechScreen.tsx';
import type { SpeechScreenModel } from '../voice/speech-screen-model.ts';

interface DropProps {
  grab: Grab;
  note: string | null;
  replyingTo: string | null;
  sceneRef: RefObject<HTMLDivElement | null>;
}

export interface IslandNote extends Decided {
  closeMs?: number;
}

export interface IslandShellProps {
  compose: Compose;
  drop: DropProps;
  view: IslandView;
  geometry: IslandGeometry;
  size: IslandSize;
  mood: ScoutMood;
  reduced: boolean;
  wave: boolean;
  hover: boolean;
  greeting: string | null;
  waiting: number;
  asking: number;
  setAside: number;
  calendar: IslandCalendar;
  calendarLine: CalendarLine | null;
  voice: Voice;
  compactVoice?: boolean;
  voiceAnswer?: boolean;
  speech: SpeechScreenModel | null;
  now: number;
  note: IslandNote | null;
  onCloseNote: () => void;
  detailFor: (chatId: string) => ConversationDetail | undefined;
  focusSignal: number;
  home: HomeBundle;
  strip: StripData;
  sparks: SparkTileActions;
  bar: BarActions;
  counts: BarCounts;
  sleepy: boolean;
  projects: readonly Project[];
  draftId: string;
  draft: QuickDraft;
  followUp: FollowUp | null;
  askSession: AskSession;
  announcement: string;
  onDraft: (draft: QuickDraft) => void;
  onTab: (panel: Panel) => void;
  onOpenChat: (id: string, runId?: string, pilotApprovalId?: string) => void;
  assistantId?: string | null;
  onCloseAssistant?: () => void;
  onOpenMeeting: (id: string) => void;
  onDecided: (decided: Decided) => void;
  onLater: () => void;
  onReview: (card: Card) => void;
  onReviewChat: (chatId: string) => void;
  onScout: () => void;
  onSent: (id: string, title: string, project: string | null) => void;
}

type Direction = 'next' | 'prev' | 'none';

function PanelPane({ panel, props }: { panel: Panel; props: IslandShellProps }) {
  const { pilot, seed, focusAsk } = useSpeechSeeds();
  const showPilot = pilot && (seed?.kind === 'pilot' || pilot.active || pilot.ready);
  const focusDelay = props.reduced ? 0 : 240;
  switch (panel) {
    case 'home':
      return (
        <IslandHome
          home={props.home}
          calendar={props.calendar}
          now={props.now}
          onOpenChat={props.onOpenChat}
        />
      );
    case 'quick':
      return (
        <QuickChat
          draftId={props.draftId}
          draft={props.draft}
          followUp={props.followUp}
          projects={props.projects}
          compose={props.compose}
          focusDelay={focusDelay}
          onDraft={props.onDraft}
          onSent={props.onSent}
          footer={<SparkTiles {...props.sparks} />}
        />
      );
    case 'ask':
      return (
        <>
          {showPilot && (
            <PilotControls
              pilot={pilot}
              close={() => focusAsk?.()}
              open={props.onOpenChat}
              compact={!!props.compactVoice}
            />
          )}
          <div hidden={showPilot} className="isl-pilot-host">
            <AskSpark
              closeScreen={props.onCloseAssistant}
              voiceAnswer={!!props.voiceAnswer}
              voice={props.voice}
              focusDelay={focusDelay}
              compact={!!props.compactVoice || !!showPilot}
              session={props.askSession}
              links={{
                reviewable: new Set(
                  [...props.home.cards, ...props.home.aside].map((card) => card.chat.id),
                ),
                onReview: props.onReviewChat,
                onOpenChat: props.onOpenChat,
              }}
            />
          </div>
        </>
      );
  }
}

function RecordingRow({ props }: { props: IslandShellProps }) {
  const { recordingId } = props.strip;
  if (!recordingId) return null;
  return <IslandRecording id={recordingId} variant="row" onOpen={props.onOpenMeeting} />;
}

function PanelBody({ panel, props }: { panel: Panel; props: IslandShellProps }) {
  const speechOnly = props.speech?.keepsPanel ? null : props.speech;
  const [shown, setShown] = useState<{ panel: Panel; direction: Direction }>({
    panel,
    direction: 'none',
  });
  if (shown.panel !== panel) {
    const forward = PANEL_ORDER.indexOf(panel) > PANEL_ORDER.indexOf(shown.panel);
    setShown({ panel, direction: forward ? 'next' : 'prev' });
  }
  return (
    <div className="isl-body">
      <IslandBar panel={panel} counts={props.counts} actions={props.bar} onTab={props.onTab} />
      <RecordingRow props={props} />
      <div key={panel} className="isl-pane" data-dir={shown.direction}>
        {speechOnly ? (
          !props.compactVoice && (
            <div className="isl-panel">
              <SpeechScreen screen={speechOnly} />
            </div>
          )
        ) : (
          <>
            {props.speech && <SpeechScreen screen={props.speech} />}
            <PanelPane panel={panel} props={props} />
          </>
        )}
      </div>
    </div>
  );
}

export function ViewBody({ props }: { props: IslandShellProps }) {
  const { view } = props;
  switch (view.kind) {
    case 'note':
      return (
        <div className="isl-body">
          <div className="isl-card isl-note" role="status">
            <div className="isl-ttl">{props.note?.title}</div>
            <div className="isl-hint">{props.note?.sub}</div>
            {props.note?.closeMs !== undefined && (
              <button
                type="button"
                className="isl-note-x"
                aria-label={`Close: ${props.note.title}`}
                onClick={props.onCloseNote}
              >
                <XIcon />
              </button>
            )}
          </div>
        </div>
      );
    case 'panel':
      if (props.assistantId)
        return (
          <div className="isl-body">
            <LiveAssistant
              surface="island"
              meetingId={props.assistantId}
              onClose={() => props.onCloseAssistant?.()}
            />
          </div>
        );
      return <PanelBody panel={view.panel} props={props} />;
    case 'card':
      return (
        <div className="isl-body">
          <RecordingRow props={props} />
          <CardView
            card={view.card}
            index={view.index}
            total={view.total}
            agent={chatAgent(view.card.chat, props.detailFor(view.card.chat.id))}
            focusSignal={props.focusSignal}
            onDecided={props.onDecided}
            onOpenChat={props.onOpenChat}
            onLater={props.onLater}
          />
        </div>
      );
    case 'now':
      return (
        <div className="isl-body">
          <RestStrip
            strip={props.strip}
            calendar={props.calendar}
            onOpen={props.onScout}
            onOpenMeeting={props.onOpenMeeting}
            onDecided={props.home.onDecided}
          />
        </div>
      );
    default:
      return null;
  }
}
