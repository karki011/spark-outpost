import './sparks-page.css';
import '../teammates/teammates.css';
import '../teammates/teammate-sheet.css';
import './builder.css';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { CrewDraft, Teammate } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { requestCrewReview } from '../chat/approvals/crew-review.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { openTeammateSheet, useTeammateCreated } from '../teammates/teammate-store.ts';
import { useTeammates } from '../teammates/use-teammates.ts';
import { DocLink } from '../ui/DocLink.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { PageTabs } from '../ui/PageTabs.tsx';
import { BuilderDock, type DockSpark } from './BuilderDock.tsx';
import { BuilderDrafts } from './BuilderDrafts.tsx';
import { forgetClosedBuilder, useOngoingBuilder } from './ongoing-builder.ts';
import { BuilderButton, BuilderButtonContext } from './builder-button.tsx';
import { CrewTab } from './CrewTab.tsx';
import { SparkDetail } from './SparkDetail.tsx';
import type { SparkView } from './SparkMenu.tsx';
import { useSparkPlaces } from './spark-places.ts';
import {
  useSparksPageRequests,
  type SparksPageRequest,
  type SparksPageTab,
} from './sparks-route.ts';
import { RunsTab, useWorkflowCount, WorkflowsTab } from './WorkflowsTab.tsx';

interface WithBuilderProps {
  open: boolean;
  chatId: string | null;
  spark?: DockSpark | null;
  onChat(chatId: string | null): void;
  onClose(): void;
  children: ReactNode;
}

function WithBuilder({ open, chatId, spark = null, onChat, onClose, children }: WithBuilderProps) {
  return (
    <>
      {children}
      {open && (
        <BuilderDock
          key={spark?.id ?? 'crew'}
          chatId={chatId}
          spark={spark}
          onChat={onChat}
          onClose={onClose}
        />
      )}
    </>
  );
}

export function SparksPage() {
  const { loading, error, teammates, starters } = useTeammates();
  const locked = !useRemoteClient().allows('settings');
  const workflows = useWorkflowCount();
  const [tab, setTab] = useState<SparksPageTab>('crew');
  const [history, setHistory] = useState<SparksPageRequest['history']>();
  const [crewFilter, setCrewFilter] = useState({ search: '', provider: '' });
  const [openId, setOpenId] = useState<string | null>(null);
  const [sparkView, setSparkView] = useState<SparkView>('home');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderChatId, setBuilderChatId] = useState<string | null>(null);
  const [sparkChat, setSparkChat] = useState(false);
  const places = useSparkPlaces<SparkView>(openId, sparkView);
  const markClosed = useOngoingBuilder(useCallback(() => setBuilderOpen(true), []));
  const closeBuilder = useCallback(() => {
    markClosed();
    setBuilderOpen(false);
    setBuilderChatId(null);
  }, [markClosed]);
  const startBuilder = useCallback(() => {
    forgetClosedBuilder();
    setBuilderChatId(null);
    setBuilderOpen(true);
  }, []);
  const closeSparkChat = useCallback(() => setSparkChat(false), []);
  const review = useCallback((draft: CrewDraft) => {
    requestCrewReview(draft.approvalId);
    if (!draft.inBuilder) {
      requestChat(draft.conversationId);
      return;
    }
    forgetClosedBuilder();
    setBuilderChatId(draft.conversationId);
    setBuilderOpen(true);
  }, []);
  const open = useCallback(
    (sparkId: string | null, view?: SparkView) => {
      places.leave();
      setTab('crew');
      setSparkView((view ?? (sparkId && places.tabOf(sparkId))) || 'home');
      setSparkChat(false);
      setOpenId(sparkId);
    },
    [places],
  );
  const openSetup = useCallback((sparkId: string) => open(sparkId, 'setup'), [open]);
  useSparksPageRequests(
    useCallback(
      (request: SparksPageRequest) => {
        open(request.sparkId, request.memory ? 'memory' : undefined);
        setHistory(request.history);
        setTab(request.tab);
        if (request.builder) startBuilder();
      },
      [open, startBuilder],
    ),
  );
  useTeammateCreated(useCallback((created: Teammate) => openSetup(created.id), [openSetup]));
  const spark = teammates.find((entry) => entry.id === openId) ?? null;

  const builder = builderOpen;
  const builderButton = useMemo(
    () => ({ open: builder, start: startBuilder }),
    [builder, startBuilder],
  );
  if (spark) {
    const chatAbout = sparkChat;
    return (
      <WithBuilder
        open={builder || chatAbout}
        chatId={chatAbout ? null : builderChatId}
        spark={chatAbout ? { id: spark.id, name: spark.name } : null}
        onChat={chatAbout ? () => {} : setBuilderChatId}
        onClose={chatAbout ? closeSparkChat : closeBuilder}
      >
        <main className="main sparks" aria-label={`Spark ${spark.name}`}>
          <SparkDetail
            spark={spark}
            view={sparkView}
            locked={locked}
            chatOpen={chatAbout}
            onView={setSparkView}
            onChat={() => {
              if (!sparkChat) closeBuilder();
              setSparkChat(!sparkChat);
            }}
            onOpenSpark={openSetup}
            onBack={() => open(null)}
          />
        </main>
      </WithBuilder>
    );
  }
  return (
    <BuilderButtonContext value={builderButton}>
      <WithBuilder
        open={builder}
        chatId={builderChatId}
        onChat={setBuilderChatId}
        onClose={closeBuilder}
      >
        <main className="main sparks" aria-labelledby="sparks-title">
          <header className="spk-top">
            <div className="spk-head">
              <div>
                <h1 id="sparks-title">Sparks</h1>
                <p>
                  {
                    {
                      crew: 'Create Sparks to use in chats and workflows.',
                      workflows: 'Combine Sparks into stages and choose when they run.',
                      runs: 'Explore results across chats and camps.',
                    }[tab]
                  }{' '}
                  <DocLink topic="Sparks" doc={{ page: 'sparks' }} />
                </p>
              </div>
              <div className="spk-head-actions">
                <BuilderButton />
                {!locked && tab === 'crew' && teammates.length > 0 && (
                  <button
                    type="button"
                    className="btn primary sm spk-new-spark"
                    onClick={() => openTeammateSheet({ kind: 'create' })}
                  >
                    <PlusIcon /> New Spark
                  </button>
                )}
              </div>
            </div>
            <BuilderDrafts builderOpen={builder} onReview={review} />
            <PageTabs
              ariaLabel="Crew, workflows and runs"
              options={[
                { id: 'crew', label: 'Crew', count: loading ? null : teammates.length },
                { id: 'workflows', label: 'Workflows', count: workflows },
                { id: 'runs', label: 'Runs' },
              ]}
              value={tab}
              onChange={(id) => {
                setHistory(undefined);
                setTab(id as SparksPageTab);
              }}
            />
          </header>
          {tab === 'crew' ? (
            <div className="spk-body" role="tabpanel" aria-label="Crew">
              <CrewTab
                filter={crewFilter}
                onFilter={setCrewFilter}
                loading={loading}
                error={error}
                sparks={teammates}
                starters={starters}
                locked={locked}
                onOpen={open}
              />
            </div>
          ) : tab === 'workflows' ? (
            <WorkflowsTab />
          ) : (
            <RunsTab initialFilter={history} />
          )}
        </main>
      </WithBuilder>
    </BuilderButtonContext>
  );
}
