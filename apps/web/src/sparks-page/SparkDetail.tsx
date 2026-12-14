import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TeammateView } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { requestChat } from '../app/chat-request.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { teammatesApi } from '../teammates/teammates-api.ts';
import { BackIcon, CheckIcon, SparkleIcon } from '../ui/icons.tsx';
import { PageTabs } from '../ui/PageTabs.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { SparkActivity } from './SparkActivity.tsx';
import { SparkSummary } from './SparkDetails.tsx';
import { SparkMemory } from './SparkMemory.tsx';
import { SparkFiles, inSkillsScope, type FilesStart } from './SparkFiles.tsx';
import { SparkStatePill, SparkStateSaid } from './SparkNow.tsx';
import { SparkSetup } from './SparkSetup.tsx';
import { statusLine } from './spark-live-model.ts';
import { useFollowSparkFolder, useSparkFolder } from './use-crew-files.ts';
import { useSparkMemory, useSparkMemoryShown } from './use-spark-memory.ts';
import { useSparkSaveState, type SaveState } from './use-spark-save.ts';

export type DetailTab = 'setup' | 'skills' | 'files' | 'memory' | 'activity';

const TAB_LABELS: Record<DetailTab, string> = {
  setup: 'Setup',
  skills: 'Instructions and skills',
  files: 'Files',
  memory: 'Memory',
  activity: 'Activity',
};

const SAVE_WORDS: Record<Exclude<SaveState, 'idle'>, string> = {
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Not saved',
};

interface SparkDetailProps {
  spark: TeammateView;
  tab: DetailTab;
  locked: boolean;
  chatOpen: boolean;
  onTab: (tab: DetailTab) => void;
  onChat: () => void;
  onOpenSpark: (sparkId: string) => void;
  onBack: () => void;
}

function useTalkTo(spark: TeammateView) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => teammatesApi.openHome(spark.id),
    onSuccess: (chat) => {
      void client.invalidateQueries({ queryKey: queryKeys.conversations });
      requestChat(chat.conversationId);
    },
  });
}

export function SparkDetail({
  spark,
  tab,
  locked,
  chatOpen,
  onTab,
  onChat,
  onOpenSpark,
  onBack,
}: SparkDetailProps) {
  const titleId = useId();
  const tabsId = useId();
  const folder = useSparkFolder(spark.id);
  useFollowSparkFolder(spark.id, chatOpen);
  const saveState = useSparkSaveState(spark.id);
  const talk = useTalkTo(spark);
  const memoryShown = useSparkMemoryShown();
  const memory = useSparkMemory(spark.id, memoryShown);
  const [trying, setTrying] = useState(false);
  const [started, setStarted] = useState<{ sparkId: string; start: FilesStart } | null>(null);
  const start = started?.sparkId === spark.id ? started.start : null;
  const now = useMinuteClock();
  const busy = spark.running > 0 || spark.needsYou > 0;
  const openFile = (next: FilesStart) => {
    setStarted({ sparkId: spark.id, start: next });
    onTab(next.kind === 'file' && !inSkillsScope(next.path) ? 'files' : 'skills');
  };
  const pickTab = (next: DetailTab) => {
    setStarted(null);
    onTab(next);
  };
  const panelId = `${tabsId}-panel-${tab}`;
  const seeWhere = () => {
    pickTab('activity');
    document.getElementById(`${tabsId}-tab-activity`)?.focus();
  };
  return (
    <>
      <header className="spk-top">
        <div className="spk-head spk-detail-head">
          <div className="spk-who">
            <button
              type="button"
              className="btn ghost sm spk-back"
              aria-label="All Sparks"
              onClick={onBack}
            >
              <BackIcon /> Sparks
            </button>
            <TeammateFace face={spark.face} state={spark.state} size={44} />
            <div>
              <h1 id={titleId}>{spark.name}</h1>
              <p>{spark.role || 'Spark'}</p>
            </div>
            <SparkStatePill spark={spark} />
          </div>
          <div className="spk-head-actions">
            {saveState !== 'idle' && (
              <span className="spk-state" role="status">
                {saveState === 'saved' && <CheckIcon />} {SAVE_WORDS[saveState]}
              </span>
            )}
            <button
              type="button"
              className="btn ghost sm spk-new-spark"
              aria-pressed={chatOpen}
              onClick={onChat}
            >
              <SparkleIcon /> Ask an agent
            </button>
            {!locked && (
              <button
                type="button"
                className="btn line sm"
                aria-pressed={trying && tab === 'setup'}
                onClick={() => {
                  setTrying(tab === 'setup' ? !trying : true);
                  onTab('setup');
                }}
              >
                Try it
              </button>
            )}
            <button
              type="button"
              className="btn primary sm"
              disabled={talk.isPending}
              onClick={() => talk.mutate()}
            >
              Talk to {spark.name}
            </button>
          </div>
        </div>
        <p className="spk-status">
          <span>{statusLine(spark, now)}</span>
          <SparkStateSaid spark={spark} />
          {busy && tab !== 'activity' && (
            <button type="button" className="btn ghost xs" onClick={seeWhere}>
              See where<span className="sr-only"> {spark.name} is working</span>
            </button>
          )}
        </p>
        {talk.isError && (
          <p className="spk-problem" role="alert">
            Couldn’t open the chat. {talk.error.message}
          </p>
        )}
        <PageTabs
          ariaLabel={`${spark.name}: setup, instructions, files${memoryShown ? ', memory' : ''} and activity`}
          idBase={tabsId}
          options={[
            { id: 'setup', label: TAB_LABELS.setup },
            { id: 'skills', label: TAB_LABELS.skills, count: folder.data?.skills.length ?? null },
            { id: 'files', label: TAB_LABELS.files, count: folder.data?.files.length ?? null },
            ...(memoryShown
              ? [
                  {
                    id: 'memory',
                    label: TAB_LABELS.memory,
                    count: memory.data?.lines.length ?? null,
                  },
                ]
              : []),
            {
              id: 'activity',
              label: TAB_LABELS.activity,
              count: spark.running > 0 ? spark.running : null,
            },
          ]}
          value={tab}
          onChange={(id) => pickTab(id as DetailTab)}
        />
      </header>
      {tab === 'setup' && locked ? (
        <div id={panelId} className="spk-body" role="tabpanel" aria-label={TAB_LABELS.setup}>
          <SparkSummary spark={spark} />
        </div>
      ) : tab === 'setup' ? (
        <div id={panelId} className="spk-body" role="tabpanel" aria-label={TAB_LABELS.setup}>
          <SparkSetup
            key={spark.id}
            spark={spark}
            trying={trying}
            onOpenFile={openFile}
            onOpenSpark={onOpenSpark}
            onDeleted={onBack}
          />
        </div>
      ) : tab === 'memory' ? (
        <div id={panelId} className="spk-body" role="tabpanel" aria-label={TAB_LABELS.memory}>
          {memoryShown && <SparkMemory key={spark.id} spark={spark} />}
        </div>
      ) : tab === 'activity' ? (
        <div id={panelId} className="spk-body" role="tabpanel" aria-label={TAB_LABELS.activity}>
          <SparkActivity key={spark.id} spark={spark} />
        </div>
      ) : (
        <div
          id={panelId}
          className="spk-body spk-body-files"
          role="tabpanel"
          aria-label={TAB_LABELS[tab]}
        >
          <SparkFiles
            key={`${spark.id}-${tab}-${start ? JSON.stringify(start) : ''}`}
            sparkId={spark.id}
            sparkName={spark.name}
            scope={tab === 'skills' ? 'skills' : 'all'}
            start={start}
          />
        </div>
      )}
    </>
  );
}
