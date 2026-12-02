import './diff-drawer.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ChangeEntry } from '@spark-outpost/contracts';
import { Counts, DiffStat } from '../../chat/changes/FileChangeList.tsx';
import { filesLabel } from '../../chat/changes/change-rules.ts';
import { EmptyScene } from '../../brand/EmptyScene.tsx';
import { CloseIcon } from '../../tasks/TaskIcons.tsx';
import { diffApi, diffKeys } from '../diff-api.ts';
import type { DiffMode } from './code-view.ts';
import { DiffPane } from './DiffPane.tsx';
import { usePaneFocused } from '../../chat/split/chat-pane.ts';
import { DRAWER_DEFAULT_WIDTH, useDrawerWidth, usePref } from './drawer-prefs.ts';
import { DrawerResizer } from './DrawerResizer.tsx';
import { entryKey } from './entry-key.ts';
import { FileList } from './FileList.tsx';
import type { LineComment } from './line-selection.ts';

const MODES: readonly DiffMode[] = ['unified', 'split'];
const WRAPS = ['off', 'on'] as const;

interface DiffDrawerProps {
  taskId: string | null;
  target: ChangeEntry | null;
  repo?: string | null;
  requestId?: number;
  onClose(): void;
  onComment?: ((comment: LineComment) => void) | undefined;
}

export function DiffDrawer({
  taskId,
  target,
  repo = null,
  requestId = 0,
  onClose,
  onComment,
}: DiffDrawerProps) {
  const summary = useQuery({
    queryKey: diffKeys.summary(taskId ?? ''),
    queryFn: () => diffApi.summary(taskId ?? ''),
    enabled: taskId !== null,
  });
  const [selected, setSelected] = useState<ChangeEntry | null>(target);
  const [seenTarget, setSeenTarget] = useState(target);
  const [picked, setPicked] = useState<string | null>(repo);
  const [seenRequest, setSeenRequest] = useState(requestId);
  if (target !== seenTarget) {
    setSeenTarget(target);
    if (target) setSelected(target);
    if (target && picked !== null && target.repo !== picked) setPicked(null);
  }
  if (requestId !== seenRequest) {
    setSeenRequest(requestId);
    if (repo !== null || target === null) setPicked(repo);
  }
  const panel = useRef<HTMLElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [reverted, setReverted] = useState<string | null>(null);
  const select = useCallback((entry: ChangeEntry) => {
    setReverted(null);
    setSelected(entry);
  }, []);
  const onReverted = useCallback((path: string) => {
    setReverted(path);
    setSelected(null);
    (tree.current ?? panel.current)?.focus();
  }, []);
  const refresh = useCallback((fresh: ChangeEntry) => {
    setSelected((current) =>
      current && current !== fresh && entryKey(current) === entryKey(fresh) ? fresh : current,
    );
  }, []);
  const [mode, setMode] = usePref<DiffMode>('spark-outpost.diff-drawer.mode', MODES, 'unified');
  const [wrap, setWrap] = usePref('spark-outpost.diff-drawer.wrap', WRAPS, 'off');
  const [width, setWidth] = useDrawerWidth();
  const paneFocused = usePaneFocused();
  const shown = width ?? DRAWER_DEFAULT_WIDTH;
  const data = summary.data;
  const empty = taskId === null || data?.files === 0;
  const repos = data?.repos ?? [];
  const manyLinked = repos.length + (data?.quietRepos?.length ?? 0) > 1;
  const pickedRepo = manyLinked && repos.some((entry) => entry.id === picked) ? picked : null;

  useEffect(() => {
    (tree.current ?? panel.current)?.focus();
  }, []);

  useEffect(() => {
    const focus = document.activeElement;
    if (focus !== panel.current && focus !== document.body) return;
    (empty ? panel.current : tree.current)?.focus();
  }, [empty]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focus = document.activeElement;
      const inside = focus !== null && panel.current?.contains(focus);
      if (!inside && !(paneFocused && focus === document.body)) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, paneFocused]);

  const label = data && !empty ? `Changes · ${filesLabel(data.files)}` : 'Changes';
  return (
    <aside
      ref={panel}
      className="dd"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={{ '--dd-w': `${shown}px` } as CSSProperties}
    >
      <DrawerResizer width={shown} onWidth={setWidth} />
      <header className="dd-head">
        <h2>Changes</h2>
        {data && !empty && (
          <span className="dd-total">
            {repos.length > 1
              ? `${filesLabel(data.files)} · ${repos.length} repos`
              : filesLabel(data.files)}
            <Counts added={data.added} removed={data.removed} />
            <DiffStat added={data.added} removed={data.removed} />
          </span>
        )}
        <button
          type="button"
          className="icon-btn dd-close"
          aria-label="Close changes"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      {taskId === null || empty ? (
        <div className="dd-none" role="status">
          <EmptyScene fill>
            <b>No changes yet</b>
            Changes will show here as the agent edits files.
          </EmptyScene>
        </div>
      ) : (
        <div className="dd-body">
          <FileList
            taskId={taskId}
            version={data?.version}
            runs={data?.runs ?? []}
            scope={{
              repos,
              quiet: data?.quietRepos ?? [],
              total: {
                files: data?.files ?? 0,
                added: data?.added ?? 0,
                removed: data?.removed ?? 0,
              },
              picked: pickedRepo,
              onPick: setPicked,
            }}
            selected={selected ? entryKey(selected) : null}
            onSelect={select}
            onFresh={refresh}
            treeRef={tree}
          />
          <DiffPane
            taskId={taskId}
            version={data?.version}
            entry={selected}
            repoName={
              manyLinked && selected?.repo
                ? (repos.find((entry) => entry.id === selected.repo)?.name ?? null)
                : null
            }
            mode={mode}
            wrap={wrap === 'on'}
            onMode={setMode}
            onWrap={(next) => setWrap(next ? 'on' : 'off')}
            reverted={reverted}
            onReverted={onReverted}
            onComment={onComment}
          />
        </div>
      )}
    </aside>
  );
}
