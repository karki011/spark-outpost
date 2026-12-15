import { useEffect, useId, useRef, useState } from 'react';
import type { TeammateView } from '@spark-outpost/contracts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { BackIcon, CheckIcon } from '../ui/icons.tsx';
import { openRunHistory } from './sparks-route.ts';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { SparkActivity, SparkTotals } from './SparkActivity.tsx';
import { SparkSummary } from './SparkDetails.tsx';
import { SparkMemory } from './SparkMemory.tsx';
import { SparkFiles, inSkillsScope, type FilesStart } from './SparkFiles.tsx';
import { EDITOR_LABELS, SparkMenu, type SparkEditor, type SparkView } from './SparkMenu.tsx';
import { SparkStatePill, SparkStateSaid } from './SparkNow.tsx';
import { SparkSetup } from './SparkSetup.tsx';
import { SparkWho } from './SparkWho.tsx';
import { useFollowSparkFolder, useSparkFolder } from './use-crew-files.ts';
import { useSparkMemory, useSparkMemoryShown } from './use-spark-memory.ts';
import { useSparkSaveState, type SaveState } from './use-spark-save.ts';

const SAVE_WORDS: Record<Exclude<SaveState, 'idle'>, string> = {
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Not saved',
};

interface SparkDetailProps {
  spark: TeammateView;
  view: SparkView;
  locked: boolean;
  chatOpen: boolean;
  onView: (view: SparkView) => void;
  onChat: () => void;
  onOpenSpark: (sparkId: string) => void;
  onBack: () => void;
}

type FocusTarget = 'editor' | 'menu';

export function SparkDetail({
  spark,
  view: asked,
  locked,
  chatOpen,
  onView,
  onChat,
  onOpenSpark,
  onBack,
}: SparkDetailProps) {
  const titleId = useId();
  const editorTitleId = useId();
  const folder = useSparkFolder(spark.id);
  useFollowSparkFolder(spark.id, chatOpen);
  const saveState = useSparkSaveState(spark.id);
  const memoryShown = useSparkMemoryShown();
  const memory = useSparkMemory(spark.id, memoryShown);
  const view = asked === 'memory' && !memoryShown ? 'home' : asked;
  const [tryingId, setTryingId] = useState<string | null>(null);
  const trying = tryingId === spark.id;
  const [started, setStarted] = useState<{ sparkId: string; start: FilesStart } | null>(null);
  const start = started?.sparkId === spark.id ? started.start : null;
  const now = useMinuteClock();
  const menuButton = useRef<HTMLButtonElement>(null);
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const wanted = useRef<FocusTarget | null>(null);
  useEffect(() => {
    const target = wanted.current;
    wanted.current = null;
    if (target === 'editor') editorTitle.current?.focus();
    if (target === 'menu') menuButton.current?.focus();
  }, [view]);
  const openFile = (next: FilesStart) => {
    setStarted({ sparkId: spark.id, start: next });
    onView(next.kind === 'file' && !inSkillsScope(next.path) ? 'files' : 'skills');
  };
  const openEditor = (next: SparkEditor) => {
    setStarted(null);
    if (next !== 'setup') setTryingId(null);
    if (next === view) editorTitle.current?.focus();
    else wanted.current = 'editor';
    onView(next);
  };
  const toggleTry = () => {
    const showing = trying && view === 'setup';
    setTryingId(showing ? null : spark.id);
    if (!showing) onView('setup');
  };
  const backToSpark = () => {
    setStarted(null);
    setTryingId(null);
    wanted.current = 'menu';
    onView('home');
  };
  const saved = saveState !== 'idle' && (
    <span className="spk-state" role="status">
      {saveState === 'saved' && <CheckIcon />} {SAVE_WORDS[saveState]}
    </span>
  );
  const menu = (
    <SparkMenu
      name={spark.name}
      buttonRef={menuButton}
      skills={folder.data?.skills.length}
      files={folder.data?.files.length}
      memory={memoryShown ? { lines: memory.data?.lines.length } : null}
      canTry={!locked}
      trying={trying && view === 'setup'}
      chatOpen={chatOpen}
      onEditor={openEditor}
      onTry={toggleTry}
      onChat={onChat}
    />
  );
  if (view === 'home') {
    return (
      <>
        <header className="spk-top spk-top-slim">
          <button
            type="button"
            className="btn ghost sm spk-back"
            aria-label="All Sparks"
            onClick={onBack}
          >
            <BackIcon /> Sparks
          </button>
          <div className="spk-head-actions">
            {saved}
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => openRunHistory({ sparkId: spark.id })}
            >
              Run history
            </button>
            <button type="button" className="btn line sm" onClick={() => openEditor('setup')}>
              {locked ? 'Setup' : 'Edit Spark'}
            </button>
          </div>
        </header>
        <div className="spk-body spk-home">
          <div className="spk-side">
            <SparkWho spark={spark} titleId={titleId} now={now} menu={menu} />
            <SparkTotals key={spark.id} sparkId={spark.id} />
          </div>
          <SparkActivity key={spark.id} spark={spark} />
        </div>
      </>
    );
  }
  const label = EDITOR_LABELS[view];
  return (
    <>
      <header className="spk-top spk-top-editor">
        <button
          type="button"
          className="btn ghost sm spk-back"
          aria-label={`Back to ${spark.name}`}
          onClick={backToSpark}
        >
          <BackIcon /> {spark.name}
        </button>
        <div className="spk-head spk-detail-head">
          <div className="spk-who">
            <TeammateFace
              face={spark.face}
              state={spark.state}
              found={spark.foundSomething}
              size={32}
            />
            <div>
              <h1 id={titleId}>{spark.name}</h1>
              <h2 ref={editorTitle} id={editorTitleId} className="spk-editor-title" tabIndex={-1}>
                {label}
              </h2>
            </div>
            <SparkStatePill spark={spark} />
            <SparkStateSaid spark={spark} />
          </div>
          <div className="spk-head-actions">
            {saved}
            {menu}
          </div>
        </div>
      </header>
      {view === 'setup' ? (
        <section className="spk-body" aria-labelledby={editorTitleId}>
          {locked ? (
            <SparkSummary spark={spark} />
          ) : (
            <SparkSetup
              key={spark.id}
              spark={spark}
              trying={trying}
              onOpenFile={openFile}
              onOpenSpark={onOpenSpark}
              onDeleted={onBack}
            />
          )}
        </section>
      ) : view === 'memory' ? (
        <section className="spk-body" aria-labelledby={editorTitleId}>
          <SparkMemory key={spark.id} spark={spark} />
        </section>
      ) : (
        <section className="spk-body spk-body-files" aria-labelledby={editorTitleId}>
          <SparkFiles
            key={`${spark.id}-${view}-${start ? JSON.stringify(start) : ''}`}
            sparkId={spark.id}
            sparkName={spark.name}
            scope={view === 'skills' ? 'skills' : 'all'}
            start={start}
          />
        </section>
      )}
    </>
  );
}
