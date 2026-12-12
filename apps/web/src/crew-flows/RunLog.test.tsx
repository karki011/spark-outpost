// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { ALL, chosenStatus, workflowChoices, type RunLogRow } from './run-log-model.ts';
import { RunLogList } from './RunLog.tsx';

afterEach(cleanup);

const NOW = new Date('2026-12-10T09:05:00.000Z').getTime();

function row(fields: Partial<WorkflowRun>, chatTitle: string | null): RunLogRow {
  return {
    chatTitle,
    run: {
      id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c11',
      workflowId: 'release-check',
      workflowName: 'Release check',
      kind: 'run',
      source: 'manual',
      status: 'succeeded',
      conversationId: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c21',
      pull: null,
      runId: null,
      stoppedBy: null,
      steps: [],
      spend: { tokens: 0, costUsd: null, costSource: null },
      startedAt: '2026-12-10T09:00:00.000Z',
      finishedAt: '2026-12-10T09:02:00.000Z',
      ...fields,
    },
  };
}

function list(extra: Partial<Parameters<typeof RunLogList>[0]> = {}) {
  const handlers = {
    onWorkflow: vi.fn(),
    onState: vi.fn(),
    onMore: vi.fn(),
    onOpen: vi.fn(),
  };
  render(
    <RunLogList
      rows={[]}
      loading={false}
      error={null}
      hasMore={false}
      loadingMore={false}
      workflows={workflowChoices([{ id: 'release-check', name: 'Release check' }])}
      workflow={ALL}
      state={ALL}
      focusId={null}
      now={NOW}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

describe('the run log', () => {
  it('says what ran, what started it, where, its state and how long it took', () => {
    list({
      rows: [
        row({}, 'Release check'),
        row(
          {
            id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c12',
            source: 'trigger',
            status: 'failed',
            pull: 'acme/web#12',
          },
          'Fix login',
        ),
        row(
          {
            id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c13',
            workflowId: 'spark-job',
            workflowName: 'Pip',
            source: 'agent',
            status: 'running',
            finishedAt: null,
          },
          'Ship it',
        ),
        row(
          {
            id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c14',
            source: 'mention',
            status: 'cancelled',
            conversationId: null,
          },
          null,
        ),
      ],
    });
    const rows = within(screen.getByRole('list', { name: 'Runs' })).getAllByRole('listitem');

    expect(rows.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^Release checkRun buttonRelease checkDone.*2m$/),
      expect.stringMatching(/^Release checkTriggerFix login · acme\/web#12Failed/),
      expect.stringMatching(/^Pip \(Spark job\)An agentShip itRunning.*5m$/),
      expect.stringMatching(/^Release checkFrom a chatChat deletedCancelled/),
    ]);
  });

  it('opens a run and asks for older runs', () => {
    const handlers = list({ rows: [row({}, 'Release check')], hasMore: true });

    fireEvent.click(screen.getByRole('button', { name: /^Open the run of Release check from / }));
    fireEvent.click(screen.getByRole('button', { name: 'Show older runs' }));

    expect(handlers.onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ id: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c11' }),
    );
    expect(handlers.onMore).toHaveBeenCalledOnce();
  });

  it('filters by workflow and by state', () => {
    const handlers = list();

    fireEvent.click(screen.getByRole('button', { name: 'Workflow' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Release check/ }));
    fireEvent.click(screen.getByRole('button', { name: 'State' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Failed/ }));

    expect(handlers.onWorkflow).toHaveBeenCalledWith('release-check');
    expect(handlers.onState).toHaveBeenCalledWith('failed');
    expect(chosenStatus('failed')).toBe('failed');
    expect(chosenStatus(ALL)).toBeNull();
  });

  it('says when nothing ran, when no run matches, and when the list failed to load', () => {
    list();
    expect(screen.getByRole('status').textContent).toContain('Nothing has run yet.');
    cleanup();
    list({ state: 'failed' });
    expect(screen.getByRole('status').textContent).toBe('No runs match these filters.');
    cleanup();
    list({ error: 'The server is not answering.' });
    expect(screen.getByRole('alert').textContent).toContain('The server is not answering.');
  });

  it('returns focus to the run that was open', () => {
    list({ rows: [row({}, 'Release check')], focusId: '7f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c11' });

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /^Open the run of Release check from / }),
    );
  });
});
