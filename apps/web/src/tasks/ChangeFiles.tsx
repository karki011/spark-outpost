import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  pullFilesSchema,
  type ChangeFolder,
  type PrWatch,
  type PullFiles,
} from '@spark-outpost/contracts';
import { Counts, FileChangeList, splitPath } from '../chat/changes/FileChangeList.tsx';
import { createDiffApi, diffKeys, FILE_PAGE_SIZE } from '../diff/diff-api.ts';
import { usePlaceApi, usePlaceConnection } from '../places/PlaceScope.tsx';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import { Disclosure } from '../ui/Disclosure.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';

function FileBrowser<T extends { path: string; repo?: string | undefined }>({
  files,
  render,
  search,
}: {
  files: readonly T[];
  search?: {
    folders: readonly ChangeFolder[];
    loading: boolean;
    value: string;
    change: (value: string) => void;
  };
  render: (files: T[]) => ReactNode;
}) {
  const [filter, setFilter] = useState('');
  const q = search?.value ?? filter;
  const [flat, setFlat] = useState(false);
  const matches = search
    ? [...files]
    : files.filter((f) => f.path.toLowerCase().includes(q.trim().toLowerCase()));
  const folders = new Map<string, T[]>();
  for (const f of matches) {
    const path = [f.repo, splitPath(f.path)[0] || 'Root'].filter(Boolean).join(' / ');
    const group = folders.get(path);
    if (group) group.push(f);
    else folders.set(path, [f]);
  }
  const totals = new Map<string, number>();
  for (const folder of search?.folders ?? []) {
    const path = [folder.repo, folder.path ? folder.path + '/' : 'Root']
      .filter(Boolean)
      .join(' / ');
    totals.set(path, (totals.get(path) ?? 0) + folder.count);
  }
  if (!search && !files.length) return <p className="wnote">No changed files.</p>;
  return (
    <>
      <div className="chg-find">
        <input
          className="inp"
          type="search"
          aria-label="Find a file or path"
          placeholder="Find a file or path"
          value={q}
          maxLength={512}
          onChange={(e) => (search?.change ?? setFilter)(e.target.value)}
        />
        <button type="button" className="btn ghost sm" onClick={() => setFlat(!flat)}>
          {flat ? 'Group by folder' : 'Show list'}
        </button>
      </div>
      {search?.loading ? null : !matches.length ? (
        <p className="wnote">No matching files.</p>
      ) : flat || q.trim() ? (
        render(matches)
      ) : (
        Array.from(folders, ([path, items]) => (
          <Disclosure
            key={path}
            title={path}
            summary={
              (totals.get(path) ?? 0) > items.length
                ? `${items.length} of ${totals.get(path)} on this page`
                : items.length
            }
          >
            {render(items)}
          </Disclosure>
        ))
      )}
    </>
  );
}

export function LocalFiles({ taskId, version }: { taskId: string; version: string }) {
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState('');
  const q = useDebouncedValue(filter.trim(), 150);
  const params = { version, q, runs: null, page };
  const diffApi = usePlaceApi(createDiffApi);
  const query = useQuery({
    queryKey: diffKeys.page(taskId, params),
    queryFn: () => diffApi.page(taskId, params),
    meta: { filter: q },
    placeholderData: (previous, old) =>
      old &&
      previous &&
      previous.version !== version &&
      previous.offset === page * FILE_PAGE_SIZE &&
      old.meta?.filter === q
        ? previous
        : undefined,
  });
  const data = query.data;
  if (data && !query.isPlaceholderData && page > 0 && data.total <= page * FILE_PAGE_SIZE)
    setPage(0);
  return (
    <>
      <QueryWait query={query} what="changed files">
        <Skeleton label="Loading files" shape="list" />
      </QueryWait>
      <FileBrowser
        search={{
          folders: data?.folders ?? [],
          loading: !data,
          value: filter,
          change: (value) => {
            setPage(0);
            setFilter(value);
          },
        }}
        files={data?.files ?? []}
        render={(entries) => <FileChangeList showRepo taskId={taskId} entries={entries} />}
      />
      {(page > 0 || (data?.total ?? 0) > FILE_PAGE_SIZE) && (
        <div className="chg-find">
          <button
            className="btn ghost sm"
            type="button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {page + 1}
            {data ? ` of ${Math.ceil(data.total / FILE_PAGE_SIZE)}` : ''}
          </span>
          <button
            className="btn ghost sm"
            type="button"
            disabled={!data || data.offset + data.files.length >= data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}

function Patches({ files }: { files: PullFiles['files'] }) {
  return files.map((file) => (
    <Disclosure
      key={file.path}
      title={file.path}
      summary={<Counts added={file.added} removed={file.removed} />}
    >
      {file.patch ? (
        <pre className="chg-patch">{file.patch}</pre>
      ) : (
        <p className="wnote">No inline diff available. View this file on GitHub.</p>
      )}
    </Disclosure>
  ));
}

export function PullFilesPane({ watch }: { watch: PrWatch }) {
  const { request } = usePlaceConnection();
  const query = useQuery({
    queryKey: ['watch-files', watch.conversationId, watch.id, watch.headSha],
    queryFn: () =>
      request(
        pullFilesSchema,
        `/conversations/${watch.conversationId}/pull-requests/${watch.id}/files`,
      ),
    staleTime: 60_000,
    retry: false,
  });
  const data = query.data;
  return (
    <section className="wsec" aria-label="Pull request files" aria-busy={query.isPending}>
      <div className="wsec-h">
        <h3>Read only</h3>
        {data?.headSha && <code title={data.headSha}>{data.headSha.slice(0, 7)}</code>}
        <a className="r" href={watch.url} target="_blank" rel="noopener noreferrer">
          Open on GitHub
        </a>
      </div>
      {watch.title && <p className="wnote">{watch.title}</p>}
      <QueryWait query={query} what="pull request files">
        <Skeleton label="Loading pull request files" shape="list" />
      </QueryWait>
      {query.isError && data && (
        <p role="alert">Refresh failed. Showing the last available files.</p>
      )}
      {data && (
        <>
          <p className="wnote">
            {data.more ? 'Showing the first ' : ''}
            {data.files.length} {data.files.length === 1 ? 'file' : 'files'}
            {data.more ? '. See GitHub for the full list.' : ''}
          </p>
          <FileBrowser files={data.files} render={(files) => <Patches files={files} />} />
        </>
      )}
    </section>
  );
}
