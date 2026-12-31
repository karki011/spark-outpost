// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationDetail, Run, WorkflowRun } from '@spark-outpost/contracts';
import { createApi } from '../../api/client.ts';
import { createBackgroundTasksApi } from '../../api/background-tasks.ts';
import { workflowRunKeys } from '../../crew-flows/runs-api.ts';
import { member, orchestration } from '../../crew/test-orchestration.ts';
import { WorkflowCardFocusContext, type WorkflowCardFocus } from '../workflow-card/card-focus.ts';
import { prWatchesKey } from '../pull-request/pr-follow-up-api.ts';
import { createStatusStore, type StatusStore } from '../status/status-store.ts';
import type { StopControl } from '../use-stop.ts';
import { NowBand } from './NowBand.tsx';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);
const backgroundTasksApi = apiFor(LOCAL_CONNECTION, createBackgroundTasksApi);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CHAT = '00000000-0000-4000-8000-0000000000c1';
const TURN = '00000000-0000-4000-8000-000000000001';
const ROUND = '00000000-0000-4000-8000-000000000002';
const LANE = '00000000-0000-4000-8000-000000000003';
const WORKFLOW = '00000000-0000-4000-8000-000000000004';
const SPARK = '00000000-0000-4000-8000-000000000005';

function run(id: string, fields: Partial<Run> = {}): Run {
  return {
    id,
    status: 'running',
    parentRunId: null,
    cancelRequested: false,
    createdAt: new Date(Date.now() - 65_000).toISOString(),
    startedAt: new Date(Date.now() - 65_000).toISOString(),
    ...fields,
  } as Run;
}

function fresh(id: string): Run {
  const now = new Date().toISOString();
  return run(id, { createdAt: now, startedAt: now });
}

function chat(runs: Run[]): ConversationDetail {
  return {
    conversation: { id: CHAT },
    runs,
    orchestrations: {},
    activity: {},
    messages: [],
    approvals: [],
    backgroundTasks: {},
  } as unknown as ConversationDetail;
}

const workflowRun = {
  id: WORKFLOW,
  workflowName: 'The Gauntlet',
  kind: 'run',
  status: 'running',
  steps: [
    {
      stepId: 'triage',
      sparkId: '00000000-0000-4000-8000-0000000000a1',
      dependsOn: [],
      state: 'running',
      runId: null,
      note: null,
      startedAt: null,
      finishedAt: null,
    },
  ],
} as unknown as WorkflowRun;

interface Shown {
  store: StatusStore;
  stop: StopControl;
}

function show(detail: ConversationDetail, focus: WorkflowCardFocus | null = null): Shown {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(prWatchesKey(CHAT), {
    watches: [{ number: 7, rounds: 2, roundRunId: ROUND, roundOutcomes: [], items: [] }],
  });
  client.setQueryData(workflowRunKeys.ofTurn(LANE), workflowRun);
  const store = createStatusStore();
  const stop: StopControl = { stopping: false, error: null, stop: vi.fn() };
  render(
    <QueryClientProvider client={client}>
      <WorkflowCardFocusContext value={focus}>
        <NowBand detail={detail} store={store} stop={stop} onOpenChat={vi.fn()} />
      </WorkflowCardFocusContext>
    </QueryClientProvider>,
  );
  return { store, stop };
}

const band = () => screen.getByRole('region', { name: 'Running in this chat' });
const toggle = () => within(band()).getByRole('button', { expanded: false });

describe('the band above the message box', () => {
  it('shows nothing while nothing runs', () => {
    show(chat([run(TURN, { status: 'succeeded' })]));
    expect(screen.queryByRole('region', { name: 'Running in this chat' })).toBeNull();
  });

  it('says no response yet, not starting, once a minute passes with nothing from the agent', () => {
    show(chat([run(TURN)]));
    expect(toggle().textContent).toContain('Turn · no response yet');
    expect(toggle().textContent).not.toContain('starting');
  });

  it('does not call a turn starting once the agent has written a reply', () => {
    const detail = chat([fresh(TURN)]);
    detail.messages.push({
      role: 'assistant',
      runId: TURN,
    } as ConversationDetail['messages'][number]);
    show(detail);
    expect(toggle().textContent).not.toContain('starting');
  });

  it("counts a reply saved on the turn's child run as started", () => {
    const child = '00000000-0000-4000-8000-000000000009';
    const detail = chat([run(TURN), run(child, { parentRunId: TURN })]);
    detail.messages.push({
      role: 'assistant',
      runId: child,
    } as ConversationDetail['messages'][number]);
    show(detail);
    expect(toggle().textContent).not.toContain('no response yet');
  });

  it('names what the turn is doing and stops it with Esc', () => {
    const view = show(chat([fresh(TURN)]));
    expect(toggle().textContent).toContain('Turn · starting');
    act(() =>
      view.store.report({
        id: TURN,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: true,
        step: 'Edit `table.tsx`',
      }),
    );
    expect(toggle().textContent).toContain('Turn · Editing table.tsx');
    const stop = within(band()).getByRole('button', { name: 'Stop turn' });
    expect(stop.getAttribute('aria-keyshortcuts')).toBe('Escape');
    expect(stop.textContent).toContain('Esc');
    fireEvent.click(stop);
    expect(view.stop.stop).toHaveBeenCalledOnce();
  });

  it('says the turn waits for you on its card, not that it is starting', () => {
    const detail = chat([run(TURN, { status: 'awaiting_approval' })]);
    detail.approvals.push({
      id: '00000000-0000-4000-8000-0000000000e1',
      runId: TURN,
      toolCallId: 'call-1',
      kind: 'execute',
      title: 'pnpm test',
      status: 'pending',
      payload: { command: 'pnpm test', paths: [] },
    } as unknown as ConversationDetail['approvals'][number]);
    show(detail);
    expect(toggle().textContent).toContain('Waiting for you · Run pnpm test?');
    expect(toggle().textContent).not.toContain('starting');
  });

  it('names the question the agent asks, not an action to allow', () => {
    const detail = chat([run(TURN, { status: 'awaiting_approval' })]);
    detail.approvals.push({
      id: '00000000-0000-4000-8000-0000000000e2',
      runId: TURN,
      toolCallId: 'call-2',
      kind: 'clarify',
      title: 'Which colour?',
      status: 'pending',
      payload: {
        paths: [],
        checkpoint: { kind: 'clarify', questions: [{ question: 'Which colour?', options: [] }] },
      },
    } as unknown as ConversationDetail['approvals'][number]);
    show(detail);
    expect(toggle().textContent).toContain('Waiting for you · Which colour?');
    expect(toggle().textContent).not.toContain('Allow this action?');
  });

  it('leaves the turn to its working line while that line is in view, and still says it aloud', async () => {
    const view = show(chat([run(TURN), run(ROUND, { prFollowUp: true })]));
    act(() => view.store.showHead(TURN, true));
    expect(within(band()).queryByRole('button', { name: 'Stop turn' })).toBeNull();
    expect(toggle().textContent).not.toContain('Turn ·');
    expect(within(band()).getByRole('button', { name: 'Stop round' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('2 running'));
    act(() => view.store.showHead(ROUND, true));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Running in this chat' })).toBeNull(),
    );
    expect(screen.getByRole('status').textContent).toContain('2 running');
    act(() => view.store.showHead(TURN, false));
    expect(within(band()).getByRole('button', { name: 'Stop turn' })).toBeTruthy();
  });

  it('shows a PR follow-up round with no turn and stops only the round', () => {
    show(chat([run(TURN, { status: 'succeeded' }), run(ROUND, { prFollowUp: true })]));
    expect(toggle().textContent).toContain('PR #7 · round 2');
    const stop = within(band()).getByRole('button', { name: 'Stop round' });
    expect(stop.getAttribute('aria-keyshortcuts')).toBeNull();
  });

  it('names the step of a workflow run outside the turn', () => {
    show(chat([run(LANE, { workflowLane: true, workflowStarted: true })]));
    expect(toggle().textContent).toContain('The Gauntlet · step 1 of 1');
    expect(within(band()).getByRole('button', { name: 'Stop workflow' })).toBeTruthy();
  });

  it('opens to one row per running thing, each Stop naming its target, and Esc closes it', () => {
    const view = show(
      chat([
        run(TURN),
        run(ROUND, { prFollowUp: true }),
        run(LANE, { workflowLane: true, workflowStarted: true }),
      ]),
    );
    expect(toggle().textContent).toContain('3');
    expect(within(band()).getByRole('button', { name: 'Stop turn' })).toBeTruthy();
    fireEvent.click(toggle());
    const opened = within(band()).getByRole('button', { expanded: true });
    expect(opened.textContent).toContain('3 running');
    const rows = within(band()).getByRole('list', { name: 'Running now' });
    expect(
      within(rows)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Stop turnEsc', 'Stop round', 'Open run view', 'Stop workflow']);
    expect(within(rows).getByText('Turn').closest('li')?.textContent).toMatch(/· 1m \ds/);
    fireEvent.keyDown(within(rows).getByRole('button', { name: 'Stop round' }), {
      key: 'Escape',
    });
    expect(within(band()).queryByRole('list', { name: 'Running now' })).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(view.stop.stop).not.toHaveBeenCalled();
    fireEvent.keyDown(toggle(), { key: 'Escape', repeat: true });
    expect(view.stop.stop).not.toHaveBeenCalled();
    fireEvent.keyDown(toggle(), { key: 'Escape' });
    expect(view.stop.stop).toHaveBeenCalledOnce();
  });

  it('stops showing a turn whose stream has ended, even while the saved chat still lists it', async () => {
    const view = show(chat([run(TURN)]));
    expect(toggle().textContent).toContain('no response yet');

    act(() =>
      view.store.report({
        id: TURN,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: false,
        step: null,
        ended: true,
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Running in this chat' })).toBeNull(),
    );
  });

  it('keeps a secret in the turn report out of the band and what it announces', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    const view = show(chat([run(TURN)]));
    act(() =>
      view.store.report({
        id: TURN,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: true,
        step: null,
        todo: 'Run GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123 gh pr list',
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(band().textContent).toContain('gh pr list');
    expect(band().textContent).not.toContain('ghp_');
    expect(toggle().querySelector('[title]')?.getAttribute('title')).not.toContain('ghp_');
    expect(screen.getByRole('status').textContent).not.toContain('ghp_');
  });

  it('says how long the turn has been quiet', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    const view = show(chat([run(TURN)]));
    act(() =>
      view.store.report({
        id: TURN,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: true,
        step: null,
        outputSeq: 4,
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
    fireEvent.click(toggle());
    expect(within(band()).getByText(/No output for 3m/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('status').textContent).toBe(
      'Turn · thinking. No output for over a minute.',
    );
    act(() =>
      view.store.report({
        id: TURN,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: true,
        step: null,
        outputSeq: 5,
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByRole('status').textContent).toBe('Turn · thinking');
  });

  it('announces what runs politely, at most once every few seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    const view = show(chat([fresh(TURN)]));
    const said = () => screen.getByRole('status').textContent;
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(said()).toBe('Turn · starting');
    for (const file of ['a.ts', 'b.ts', 'c.ts']) {
      act(() =>
        view.store.report({
          id: TURN,
          name: 'Claude',
          provider: 'claude',
          kind: 'agent',
          working: true,
          step: `Read \`${file}\``,
        }),
      );
      await act(() => vi.advanceTimersByTimeAsync(500));
    }
    expect(said()).toBe('Turn · starting');
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(said()).toBe('Turn · Reading c.ts');
  });

  it("stops one Spark by name and each background command, a Spark's own included", async () => {
    const cancel = vi.spyOn(api, 'cancelRun').mockResolvedValue({} as Run);
    const stopTask = vi.spyOn(backgroundTasksApi, 'stop').mockResolvedValue({ requested: true });
    const spark = member({
      runId: SPARK,
      role: 'spark',
      name: 'Triage',
      status: 'running',
      finishedAt: null,
    });
    const detail = {
      ...chat([run(TURN)]),
      orchestrations: { [TURN]: orchestration({ runId: TURN, crew: [spark] }) },
      backgroundTasks: {
        [TURN]: [
          {
            id: 'task-1',
            title: 'pnpm test:changed',
            state: 'running',
            canStop: true,
            hasOutput: false,
            startedAt: Date.now(),
          },
        ],
        [SPARK]: [
          {
            id: 'task-2',
            title: 'pnpm lint',
            state: 'running',
            canStop: true,
            hasOutput: false,
            startedAt: Date.now(),
          },
        ],
      },
    } as unknown as ConversationDetail;
    show(detail);
    fireEvent.click(toggle());
    const rows = within(band()).getByRole('list', { name: 'Running now' });
    fireEvent.click(within(rows).getByRole('button', { name: 'Stop Triage' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(SPARK, expect.anything()));
    const [turnTask, sparkTask] = within(rows).getAllByRole('button', { name: 'Stop' });
    expect(within(rows).getByText('pnpm lint')).toBeTruthy();
    fireEvent.click(turnTask!);
    await waitFor(() => expect(stopTask).toHaveBeenCalledWith(TURN, 'task-1'));
    fireEvent.click(sparkTask!);
    await waitFor(() => expect(stopTask).toHaveBeenCalledWith(SPARK, 'task-2'));
    vi.restoreAllMocks();
  });

  it('opens when the thread asks to show a running workflow', () => {
    const setOpenTurn = vi.fn();
    const focus: WorkflowCardFocus = {
      openTurn: LANE,
      setOpenTurn,
      dismissed: new Set(),
      dismiss: vi.fn(),
    };
    show(chat([run(LANE, { workflowLane: true, workflowStarted: true })]), focus);
    expect(within(band()).getByRole('list', { name: 'Running now' })).toBeTruthy();
    expect(setOpenTurn).toHaveBeenCalledWith(null);
  });

  it('opens again when the thread asks again after the band was closed', () => {
    const lane = chat([run(LANE, { workflowLane: true, workflowStarted: true })]);
    let openTurn: string | null = LANE;
    const focus = (): WorkflowCardFocus => ({
      openTurn,
      setOpenTurn: (next) => {
        openTurn = next;
      },
      dismissed: new Set(),
      dismiss: vi.fn(),
    });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(workflowRunKeys.ofTurn(LANE), workflowRun);
    const store = createStatusStore();
    const stop: StopControl = { stopping: false, error: null, stop: vi.fn() };
    const tree = () => (
      <QueryClientProvider client={client}>
        <WorkflowCardFocusContext value={focus()}>
          <NowBand detail={lane} store={store} stop={stop} onOpenChat={vi.fn()} />
        </WorkflowCardFocusContext>
      </QueryClientProvider>
    );
    const view = render(tree());
    view.rerender(tree());
    fireEvent.click(within(band()).getByRole('button', { expanded: true }));
    expect(within(band()).queryByRole('list', { name: 'Running now' })).toBeNull();
    openTurn = LANE;
    view.rerender(tree());
    expect(within(band()).getByRole('list', { name: 'Running now' })).toBeTruthy();
  });

  it('answers a request to show a workflow once, so a remount stays closed', () => {
    let openTurn: string | null = LANE;
    const focus = (): WorkflowCardFocus => ({
      openTurn,
      setOpenTurn: (next) => {
        openTurn = next;
      },
      dismissed: new Set(),
      dismiss: vi.fn(),
    });
    const lane = chat([run(LANE, { workflowLane: true, workflowStarted: true })]);
    show(lane, focus());
    expect(within(band()).getByRole('list', { name: 'Running now' })).toBeTruthy();
    expect(openTurn).toBeNull();
    cleanup();
    show(lane, focus());
    expect(within(band()).queryByRole('list', { name: 'Running now' })).toBeNull();
  });
});
