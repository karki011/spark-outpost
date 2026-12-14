import './home.css';
import './home-rows.css';
import './home-panels.css';
import './home-layout.css';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_ASSISTANT_IDENTITY, type ConversationSummary } from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../api/assistant.ts';
import { useAttentionItems, useMarkAttention } from '../attention/use-attention.ts';
import { useUpcoming } from '../calendar/use-upcoming.ts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { ReadyLine } from '../reviews/ReadyLine.tsx';
import { requestSettings } from '../settings/settings-request.ts';
import { SlackMentions } from '../slack/SlackMentions.tsx';
import { slackMentionRows } from '../slack/slack-mentions-model.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { openTeammateSheet } from '../teammates/teammate-store.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { AssistantCard } from './AssistantCard.tsx';
import { HomeBox } from './HomeBox.tsx';
import { HomeBrief } from './HomeBrief.tsx';
import { HomeCard } from './HomeCards.tsx';
import { HomeChecks } from './HomeChecks.tsx';
import { HomeLayout } from './HomeLayout.tsx';
import { HomeStrip } from './HomeStrip.tsx';
import { MeetingLine } from './MeetingLine.tsx';
import { NeedsFeed } from './NeedsFeed.tsx';
import { ProviderNotice } from './ProviderNotice.tsx';
import { WorkingNow } from './WorkingNow.tsx';
import { needsYou, runningNow } from './home-model.ts';
import { feedRows } from './needs-model.ts';
import { HomeAnswersProvider } from './use-answer-card.tsx';
import { useMeetingLead } from './use-meeting-lead.ts';
import { workingNow } from './working-now-model.ts';

const ENTER_MS = 700;

interface HomeProps {
  chats: readonly ConversationSummary[];
  loading: boolean;
  draftId: string;
  onOpenChat: (chat: ConversationSummary) => void;
  onRotateDraft: (nextDraftId: string) => void;
  onOpenId: (conversationId: string) => void;
  onChats: () => void;
  onTickets: (itemId: string | null) => void;
  onProviders: () => void;
}

function useEntering(): boolean {
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setEntering(false), ENTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return entering;
}

export function Home(props: HomeProps) {
  const { chats, onOpenChat, onOpenId } = props;
  const projects = useProjects();
  const entering = useEntering();
  const now = useMinuteClock();
  const remote = useRemoteClient();
  const crew = useTeammates();
  const assistant = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const attention = useAttentionItems();
  const markAttention = useMarkAttention();
  const day = useUpcoming(now);
  const meeting = useMeetingLead(day, now);

  const sparks = crew.teammates;
  const identity = assistant.data?.identity ?? DEFAULT_ASSISTANT_IDENTITY;
  const blocked = needsYou(chats).filter((item) => item.tone !== 'done');
  const projectById = new Map(projects.data?.map((project) => [project.id, project.name]));
  const work = workingNow(sparks, runningNow(chats), ({ chat }) => {
    const first = chat.projectIds[0];
    return (first && projectById.get(first)) ?? 'No camp';
  });
  const loading = props.loading || !attention.loaded || day.pending;
  const camps = (projects.data ?? []).map(({ id, name }) => ({ id, name }));

  return (
    <HomeAnswersProvider>
      <HomeLayout
        entering={entering}
        loading={loading}
        strip={
          <HomeStrip
            identity={identity}
            sparks={sparks}
            now={now}
            loading={crew.loading}
            onOpenSpark={(sparkId) => openSparksPage(sparkId)}
            onNewSpark={
              remote.allows('settings') ? () => openTeammateSheet({ kind: 'create' }) : null
            }
          />
        }
        side={
          <>
            <AssistantCard
              view={assistant.data}
              counts={{ needsYou: blocked.length, working: work.length }}
              loading={assistant.isPending}
              onManage={remote.remote ? null : () => requestSettings('assistant')}
            />
            <MeetingLine day={day} meeting={meeting} now={now} />
            <SlackMentions
              rows={slackMentionRows(attention.items)}
              now={now}
              onRead={(key) => markAttention([key], 'read')}
              onDismiss={(key) => markAttention([key], 'dismiss')}
            />
            <HomeBrief
              chats={chats}
              flagged={blocked.length}
              now={now}
              onOpenChat={onOpenChat}
              onOpenId={onOpenId}
              onTickets={props.onTickets}
            />
          </>
        }
        box={
          <HomeBox
            identity={identity}
            acts={assistant.data?.settings.acts ?? 'manual'}
            sparks={sparks}
            camps={camps}
            draftId={props.draftId}
            onRotateDraft={props.onRotateDraft}
            onOpenId={onOpenId}
          />
        }
        foot={
          <p className="home-foot">
            <button type="button" className="hlink" onClick={props.onChats}>
              All chats
            </button>
          </p>
        }
      >
        <ProviderNotice onSettings={props.onProviders} />
        {blocked.length > 0 && (
          <HomeCard id="home-needs" title="Needs you" count={blocked.length} className="home-needs">
            <NeedsFeed rows={feedRows(blocked, now)} sparks={sparks} onOpen={onOpenChat} />
          </HomeCard>
        )}
        <ReadyLine />
        <WorkingNow rows={work} onOpenId={onOpenId} onRuns={() => openSparksPage(null, 'runs')} />
        <HomeChecks sparks={sparks} now={now} onOpenSpark={(sparkId) => openSparksPage(sparkId)} />
      </HomeLayout>
    </HomeAnswersProvider>
  );
}
