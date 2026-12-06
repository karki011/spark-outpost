import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
  type RefObject,
  type UIEvent,
} from 'react';
import type { ChangeEntry, ChangeRepo, ChangeRunSummary } from '@spark-outpost/contracts';
import { useDebouncedValue } from '../../ui/use-debounced-value.ts';
import { FILE_PAGE_SIZE } from '../diff-api.ts';
import {
  fileIndexAt,
  flatRows,
  groupedRows,
  landingRow,
  parentRow,
  repoRows,
  type TreeRow,
} from '../file-rows.ts';
import { pagesInRange, revealScrollTop, visibleRange } from '../virtual-window.ts';
import { FileRowView, FolderRowView, RepoRowView, SkeletonRow } from './FileRows.tsx';
import { RepoPicker } from './RepoPicker.tsx';
import { entryKey } from './entry-key.ts';
import { fileNoteKey } from '../notes/notes-model.ts';
import { useFilePages, useFirstPage } from './use-file-pages.ts';

const ROW_HEIGHT = 30;
const OVERSCAN = 8;
const FIRST_SKELETONS = 12;

export interface RepoScope {
  repos: readonly ChangeRepo[];
  quiet: readonly string[];
  total: { files: number; added: number; removed: number };
  picked: string | null;
  onPick(repo: string | null): void;
}

interface FileListProps {
  taskId: string;
  version: string | undefined;
  runs: readonly ChangeRunSummary[];
  scope: RepoScope;
  selected: string | null;
  onSelect(entry: ChangeEntry): void;
  onFresh(entry: ChangeEntry): void;
  treeRef: Ref<HTMLDivElement>;
  noteCounts?: ReadonlyMap<string, number>;
}

function useViewport(scroller: RefObject<HTMLDivElement | null>) {
  const [view, setView] = useState({ top: 0, height: 600 });
  const frame = useRef(0);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setView((current) => ({ ...current, height: element.clientHeight })),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [scroller]);
  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setView({ top: element.scrollTop, height: element.clientHeight });
    });
  };
  return { view, onScroll };
}

function runLabels(runs: readonly ChangeRunSummary[]): Map<string, string> {
  const live = runs.filter((run) => !run.revertedAt);
  if (live.length < 2) return new Map();
  return new Map(live.map((run, index) => [run.runId, run.name ?? `Run ${index + 1}`]));
}

export function FileList({
  taskId,
  version,
  runs,
  scope,
  selected,
  onSelect,
  onFresh,
  treeRef,
  noteCounts,
}: FileListProps) {
  const [filter, setFilter] = useState('');
  const q = useDebouncedValue(filter.trim(), 150);
  const [grouped, setGrouped] = useState(true);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState(0);
  const repo = scope.picked;
  const listing = `${repo ?? ''}\u0000${q}`;
  const [shownListing, setShownListing] = useState(listing);
  const scroller = useRef<HTMLDivElement>(null);
  const { view, onScroll } = useViewport(scroller);
  const first = useFirstPage(taskId, version, q, repo);
  const total = first.data?.total ?? 0;
  const folders = first.data?.folders;
  const manyRepos = scope.repos.length + scope.quiet.length > 1;
  const headers = manyRepos && repo === null;
  const model = useMemo(() => {
    if (headers && folders) return repoRows(folders, collapsed, grouped);
    return grouped && folders ? groupedRows(folders, collapsed) : flatRows(total);
  }, [headers, grouped, folders, collapsed, total]);
  if (shownListing !== listing) {
    setShownListing(listing);
    setActive(0);
  }
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [listing, grouped]);
  const range = visibleRange({
    scrollTop: view.top,
    viewport: view.height,
    rowHeight: ROW_HEIGHT,
    count: model.count,
    overscan: OVERSCAN,
  });
  const pages = pagesInRange(range, (row) => fileIndexAt(model, row), FILE_PAGE_SIZE);
  const fileAt = useFilePages(taskId, version, q, repo, first.data, pages);
  const labels = runLabels(runs);
  const repoById = new Map(scope.repos.map((entry) => [entry.id, entry]));
  const current = model.count === 0 ? 0 : landingRow(model, Math.min(active, model.count - 1), -1);

  const reveal = (row: number) => {
    const element = scroller.current;
    if (!element) return;
    const top = revealScrollTop(row, ROW_HEIGHT, element.scrollTop, element.clientHeight);
    if (top !== element.scrollTop) element.scrollTop = top;
  };
  const move = (row: number, step = 1) => {
    if (model.count === 0) return;
    const next = landingRow(model, Math.min(model.count - 1, Math.max(0, row)), step);
    setActive(next);
    reveal(next);
  };
  const toggleGroup = (key: string, open: boolean) => {
    setCollapsed((shut) => {
      const next = new Set(shut);
      if (open) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const activate = (row: TreeRow, index: number) => {
    setActive(index);
    if (row.kind === 'folder' || row.kind === 'repo') toggleGroup(row.key, row.collapsed);
    else if (row.kind === 'file') {
      const entry = fileAt(row.index);
      if (entry) onSelect(entry);
    }
  };

  const latest = useRef({ model, activate });
  useEffect(() => {
    latest.current = { model, activate };
  });
  const onRowClick = useCallback((index: number) => {
    const { model: rows, activate: open } = latest.current;
    open(rows.at(index), index);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (model.count === 0) return;
    const row = model.at(current);
    const page = Math.max(1, Math.floor(view.height / ROW_HEIGHT) - 1);
    const group = row.kind === 'folder' || row.kind === 'repo' ? row : null;
    const moves: Record<string, () => void> = {
      ArrowDown: () => move(current + 1),
      ArrowUp: () => move(current - 1, -1),
      Home: () => move(0),
      End: () => move(model.count - 1, -1),
      PageDown: () => move(current + page),
      PageUp: () => move(current - page, -1),
      Enter: () => activate(row, current),
      ' ': () => activate(row, current),
      ArrowRight: () => {
        if (group?.collapsed) toggleGroup(group.key, true);
        else if (group) move(current + 1);
      },
      ArrowLeft: () => {
        if (group && !group.collapsed) {
          toggleGroup(group.key, false);
          return;
        }
        const parent = parentRow(model, current);
        if (parent !== null) move(parent, -1);
      },
    };
    const action = moves[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const rows = [];
  let shownSelected: ChangeEntry | null = null;
  for (let slot = range.start; slot < range.end; slot++) {
    const found = model.at(slot);
    if (found.kind === 'tail' && found.header >= range.start) continue;
    const index = found.kind === 'tail' ? found.header : slot;
    const row = model.at(index);
    if (row.kind === 'tail') continue;
    const id = `dd-row-${index}`;
    const top = index * ROW_HEIGHT;
    const isActive = index === current;
    const placed = {
      index,
      top,
      active: isActive,
      position: row.position,
      setSize: row.setSize,
      onActivate: onRowClick,
    };
    if (row.kind === 'repo') {
      rows.push(
        <RepoRowView
          key={`r:${row.id}`}
          {...placed}
          repo={repoById.get(row.id) ?? null}
          fallback={row.id}
          count={row.count}
          collapsed={row.collapsed}
        />,
      );
      continue;
    }
    if (row.kind === 'folder') {
      rows.push(
        <FolderRowView
          key={`f:${row.key}:${row.position}`}
          {...placed}
          level={row.level}
          path={row.path}
          count={row.count}
          collapsed={row.collapsed}
        />,
      );
      continue;
    }
    const entry = fileAt(row.index);
    if (entry && selected === entryKey(entry)) shownSelected = entry;
    rows.push(
      entry ? (
        <FileRowView
          key={entryKey(entry)}
          {...placed}
          level={row.level}
          entry={entry}
          selected={selected === entryKey(entry)}
          run={labels.get(entry.runId) ?? null}
          repo={manyRepos && entry.repo ? (repoById.get(entry.repo)?.name ?? null) : null}
          inFolder={row.folder !== null}
          notes={noteCounts?.get(fileNoteKey(entry)) ?? 0}
        />
      ) : (
        <SkeletonRow key={`s:${row.index}`} id={id} row={row} top={top} />
      ),
    );
  }

  useEffect(() => {
    if (shownSelected) onFresh(shownSelected);
  }, [shownSelected, onFresh]);

  const loading = first.isPending;
  const shownRow = !loading && current >= range.start && current < range.end;
  return (
    <div className="dd-files">
      <div className="dd-files-tools">
        <input
          type="search"
          className="inp dd-filter"
          placeholder="Filter files"
          aria-label="Filter files"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <button
          type="button"
          className="dd-tool"
          aria-pressed={grouped}
          onClick={() => setGrouped(!grouped)}
        >
          Folders
        </button>
      </div>
      {manyRepos && (
        <RepoPicker
          repos={scope.repos}
          quiet={scope.quiet}
          total={scope.total}
          value={repo}
          onChange={scope.onPick}
        />
      )}
      <p className="dd-files-count" aria-live="polite">
        {loading ? '' : `${total.toLocaleString('en-US')} ${total === 1 ? 'file' : 'files'}`}
      </p>
      <div
        ref={treeRef}
        className="dd-tree"
        role="tree"
        aria-label="Changed files"
        aria-busy={loading || undefined}
        aria-activedescendant={shownRow ? `dd-row-${current}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        <div ref={scroller} className="dd-tree-scroll" onScroll={onScroll}>
          <div
            className="dd-tree-space"
            style={{ height: (loading ? FIRST_SKELETONS : model.count) * ROW_HEIGHT }}
          >
            {loading
              ? Array.from({ length: FIRST_SKELETONS }, (_, index) => (
                  <SkeletonRow
                    key={index}
                    id={`dd-skel-${index}`}
                    row={null}
                    top={index * ROW_HEIGHT}
                  />
                ))
              : rows}
          </div>
        </div>
        {!loading && total === 0 && (
          <p className="dd-files-empty">{q ? 'No files match.' : 'No file changes yet.'}</p>
        )}
      </div>
    </div>
  );
}
