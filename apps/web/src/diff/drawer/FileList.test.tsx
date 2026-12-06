// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEntry, ChangePage, ChangeRepo } from '@spark-outpost/contracts';
import { entryKey } from './entry-key.ts';
import { FileList, type RepoScope } from './FileList.tsx';

const TASK = '00000000-0000-4000-8000-000000000004';
const RUN = '00000000-0000-4000-8000-000000000001';

function file(repo: string, path: string, extra: Partial<ChangeEntry> = {}): ChangeEntry {
  return {
    runId: RUN,
    repo,
    path,
    change: 'modified',
    added: 2,
    removed: 1,
    shown: 'text',
    ...extra,
  };
}

const repos: ChangeRepo[] = [
  { id: 'r1', name: 'data-plane', branch: 'spark/data', files: 2, added: 4, removed: 2 },
  { id: 'r2', name: 'web-apps', branch: 'spark/web', files: 1, added: 2, removed: 1 },
];

const allFiles = [
  file('r1', 'src/app.ts'),
  file('r1', 'src/cache.go', { change: 'added', untracked: true, removed: 0 }),
  file('r2', 'src/app.ts'),
];

function pageFor(url: URL): ChangePage {
  const repo = url.searchParams.get('repo');
  const files = repo ? allFiles.filter((entry) => entry.repo === repo) : allFiles;
  const folders = repo
    ? [{ path: 'src', repo, start: 0, count: files.length }]
    : [
        { path: 'src', repo: 'r1', start: 0, count: 2 },
        { path: 'src', repo: 'r2', start: 2, count: 1 },
      ];
  return { version: 'v1', total: files.length, offset: 0, files, folders };
}

let requested: URL[] = [];

beforeEach(() => {
  requested = [];
  Element.prototype.scrollTo = () => undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(String(input), 'http://spark.test');
      requested.push(url);
      return Response.json(pageFor(url));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function scope(overrides: Partial<RepoScope> = {}): RepoScope {
  return {
    repos,
    quiet: [],
    total: { files: 3, added: 6, removed: 3 },
    picked: null,
    onPick: () => undefined,
    ...overrides,
  };
}

function show(
  repoScope: RepoScope,
  selected: string | null = null,
  noteCounts?: ReadonlyMap<string, number>,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onSelect = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <FileList
        taskId={TASK}
        version="v1"
        runs={[]}
        scope={repoScope}
        selected={selected}
        onSelect={onSelect}
        onFresh={() => undefined}
        treeRef={{ current: null }}
        {...(noteCounts ? { noteCounts } : {})}
      />
    </QueryClientProvider>,
  );
  return { onSelect, view, client };
}

describe('Changes drawer file list with several repos', () => {
  it('hides the repo picker and repo headers when one repo changed', async () => {
    show(scope({ repos: [repos[0]!] }));
    await screen.findAllByRole('treeitem', { name: /src\/app\.ts/ });
    expect(screen.queryByRole('button', { name: /Showing changes in/ })).toBeNull();
    expect(
      screen.queryByRole('treeitem', { name: /Uncommitted changes on this branch/ }),
    ).toBeNull();
  });

  it('groups files under a header per repo with branch and file count', async () => {
    show(scope());
    const header = await screen.findByRole('treeitem', {
      name: /^data-plane, spark\/data · 2 files/,
    });
    expect(header.getAttribute('aria-level')).toBe('1');
    expect(header.textContent).not.toContain('Uncommitted');
    expect(screen.getByRole('treeitem', { name: /^web-apps/ })).toBeTruthy();
    const folders = Array.from(document.querySelectorAll('.dd-folder'));
    expect(folders.map((row) => row.getAttribute('aria-level'))).toEqual(['2', '2']);
    expect(folders.map((row) => row.textContent)).toEqual(['src2', 'src1']);
  });

  it('marks a file that has notes with their count', async () => {
    show(scope(), null, new Map([['r2:src/app.ts', 2]]));
    const noted = await screen.findByRole('treeitem', {
      name: /src\/app\.ts.*in web-apps, 2 notes$/,
    });
    expect(noted.querySelector('.dd-file-notes')?.textContent).toBe('2');
    const plain = screen.getByRole('treeitem', { name: /src\/app\.ts.*in data-plane$/ });
    expect(plain.querySelector('.dd-file-notes')).toBeNull();
  });

  it('marks an untracked file with U and an untracked tag', async () => {
    show(scope());
    const row = await screen.findByRole('treeitem', {
      name: /cache\.go, New file git isn’t tracking yet/,
    });
    expect(row.textContent).toContain('U');
    expect(row.textContent).toContain('untracked');
  });

  it('lists the repos, the quiet ones, and sends the picked repo with the page query', async () => {
    const onPick = vi.fn();
    const { view, client } = show(scope({ quiet: ['entities', 'telemetry'], onPick }));
    const button = await screen.findByRole('button', { name: 'Showing changes in all repos' });
    expect(button.textContent).toContain('All repos · 2');
    fireEvent.click(button);
    const menu = screen.getByRole('menu', { name: 'Show changes in' });
    expect(within(menu).getByText('Linked with no changes: entities, telemetry')).toBeTruthy();
    const options = within(menu).getAllByRole('menuitemradio');
    expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    await vi.waitFor(() => expect(document.activeElement).toBe(options[0]));
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(options[1]);
    fireEvent.click(options[2]!);
    expect(onPick).toHaveBeenCalledWith('r2');
    expect(document.activeElement).toBe(button);

    view.rerender(
      <QueryClientProvider client={client}>
        <FileList
          taskId={TASK}
          version="v1"
          runs={[]}
          scope={scope({ picked: 'r2' })}
          selected={null}
          onSelect={() => undefined}
          onFresh={() => undefined}
          treeRef={{ current: null }}
        />
      </QueryClientProvider>,
    );
    await vi.waitFor(() =>
      expect(requested.some((url) => url.searchParams.get('repo') === 'r2')).toBe(true),
    );
    expect(await screen.findByRole('button', { name: 'Showing changes in web-apps' })).toBeTruthy();
    await vi.waitFor(() =>
      expect(screen.queryByRole('treeitem', { name: /^data-plane/ })).toBeNull(),
    );
  });

  it('keeps the same path in two repos apart when selecting', async () => {
    const second = allFiles[2]!;
    const { onSelect } = show(scope(), entryKey(second));
    const rows = await screen.findAllByRole('treeitem', { name: /^src\/app\.ts, modified/ });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(entryKey(allFiles[0]!)).not.toBe(entryKey(second));
    fireEvent.click(rows[0]!);
    expect(onSelect).toHaveBeenCalledWith(allFiles[0]);
  });

  it('keeps the repo header and picker when only one of two linked repos changed', async () => {
    show(scope({ repos: [repos[1]!], quiet: ['data-plane'] }));
    expect(await screen.findByRole('treeitem', { name: /^web-apps/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Showing changes in all repos' })).toBeTruthy();
  });

  it('shows each file’s folder when Folders is off under repo headers', async () => {
    show(scope());
    await screen.findByRole('treeitem', { name: /^data-plane/ });
    fireEvent.click(screen.getByRole('button', { name: /Folders/ }));
    await vi.waitFor(() => expect(document.querySelectorAll('.dd-folder')).toHaveLength(0));
    const dirs = Array.from(document.querySelectorAll('.dd-file .dd-dir'));
    expect(dirs.map((dir) => dir.textContent)).toEqual(['src/', 'src/', 'src/']);
  });
});
