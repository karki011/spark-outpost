// @vitest-environment jsdom
import { useState, type ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConversationDetail, Run, ThreadReport, WorkflowRun } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import { runAgent } from '../../crew/crew-projection.ts';
import { member, orchestration } from '../../crew/test-orchestration.ts';
import { workflowRunOfTurnQuery } from '../../crew-flows/use-workflow-runs.ts';
import { AutomatedTurn } from '../automated/AutomatedTurn.tsx';
import { RoundGroups } from '../automated/RoundGroups.tsx';
import { AgentBlock } from '../crew/AgentBlock.tsx';
import { CrewTurn } from '../crew/CrewTurn.tsx';
import { crewTurn } from '../crew/stored-turn-fixture.ts';
import { Markdown } from '../markdown/Markdown.tsx';
import { prWatchesQuery } from '../pull-request/pr-follow-up-api.ts';
import { QuietTicks } from '../quiet-ticks/QuietTicks.tsx';
import { TurnRows } from '../rows/TurnRows.tsx';
import { turnRowParts } from '../rows/turn-rows.ts';
import { ReportBlock } from '../threads/ReportBlock.tsx';
import { WorkflowLine } from '../workflow-card/WorkflowLine.tsx';
import { CHAT, Chat, find, frames, installFindStubs, search, stops } from './find-test-chat.tsx';

installFindStubs();

function withQueries(children: ReactNode, watches: readonly unknown[] = []) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData<unknown>(prWatchesQuery(CHAT).queryKey, { watches });
  client.setQueryData<unknown>(workflowRunOfTurnQuery('r1').queryKey, WORKFLOW_RUN);
  return (
    <QueryClientProvider client={client}>
      <Chat>{children}</Chat>
    </QueryClientProvider>
  );
}

const run = (id: string) =>
  ({
    id,
    status: 'succeeded',
    createdAt: '2026-12-11T14:00:00.000Z',
    finishedAt: '2026-12-11T14:01:00.000Z',
  }) as unknown as Run;
const RUNS = [run('r1'), run('r2')];
const detail = {
  conversation: { id: CHAT },
  approvals: [],
  runs: RUNS,
  memberMessages: [],
} as unknown as ConversationDetail;
const reply = ({ id }: Run) => <Markdown key={id} text={`needle in ${id}`} />;
const automated = (each: Run) => (
  <AutomatedTurn key={each.id} run={each} detail={detail} message="needle Spark sent">
    {reply(each)}
  </AutomatedTurn>
);

const STEP_RUN = '00000000-0000-4000-8000-0000000000b1';
const WORKFLOW_RUN = {
  id: 'w1',
  workflowId: 'w',
  workflowName: 'Review',
  status: 'succeeded',
  steps: [
    { stepId: 'check', dependsOn: [], state: 'succeeded', runId: STEP_RUN, note: 'A needle here.' },
  ],
} as unknown as WorkflowRun;
const STEPS = orchestration({
  runId: 'r1',
  status: 'succeeded',
  crew: [
    member({
      runId: STEP_RUN,
      role: 'spark',
      name: 'Checker',
      status: 'succeeded',
      spark: {
        id: '00000000-0000-4000-8000-0000000000c1',
        role: 'reviewer',
        only: true,
        step: 'check',
      },
    }),
  ],
});

const REPORT: ThreadReport = {
  status: 'ready_for_review',
  reason: null,
  result: null,
  changed: 'A needle client.',
  risks: 'The needle is sharp.',
  blockers: '',
  said: '',
  suggested: [],
  branch: 'spark/x',
  committed: true,
  pushed: true,
  pullRequest: null,
};

const outcome = (runId: string, round: number) => ({
  runId,
  round,
  replied: 1,
  pushed: false,
  needs: 0,
});
const WATCH = {
  id: 'watch',
  number: 4,
  items: [],
  rounds: 2,
  roundOutcomes: [outcome('r1', 1), outcome('r2', 2)],
};

describe('folds', () => {
  it('counts notes folded into finished work, opens the fold and lands on them', async () => {
    function Work() {
      const [open, setOpen] = useState(false);
      const text = 'A needle first.\n\nThe needle answer.';
      return (
        <TurnRows
          parts={turnRowParts({
            text,
            steps: [
              {
                name: 'Read `needle.ts`',
                status: 'done',
                textOffset: 17,
                textBefore: 'A needle first.\n\n',
                textHeld: 0,
              },
            ],
            commands: [],
          })}
          context={{
            runId: 'run',
            working: false,
            waiting: false,
            changes: null,
            todo: null,
            answers: new Map(),
          }}
          fold={{ open, seconds: 3, onToggle: () => setOpen(!open) }}
        >
          {(part) => <Markdown text={part} />}
        </TurnRows>
      );
    }
    const { container } = render(
      <Chat>
        <Work />
      </Chat>,
    );
    expect(container.querySelectorAll('.md')).toHaveLength(1);
    await search('needle');
    expect(find().found?.matches).toBe(2);
    expect(container.querySelector('.turn-fold-body .trows')).not.toBeNull();
    expect(await stops()).toHaveLength(2);
  });

  it('mounts no folded text while nobody is finding', () => {
    const turn = crewTurn('succeeded');
    const { container } = render(withQueries(<CrewTurn {...turn} repo={null} />));
    expect(container.textContent).not.toContain('Store built with a Map.');
  });

  it('opens each member of a parallel group', async () => {
    const turn = crewTurn('succeeded');
    const { container } = render(withQueries(<CrewTurn {...turn} repo={null} />));
    await search('store');
    const members = [...container.querySelectorAll('.par-body')];
    expect(members).toHaveLength(2);
    await stops();
    expect(members.every((member) => !(member as HTMLElement).hidden)).toBe(true);
  });

  it('opens a folded agent and finds the same match in what it draws', async () => {
    const turn = crewTurn('succeeded');
    const atlas = turn.orchestration.crew[0]!;
    const { container } = render(
      withQueries(
        <AgentBlock
          agent={runAgent(atlas, turn.orchestration, [])}
          anchor="atlas"
          live={false}
          collapsed
          conversationId={CHAT}
          steps={[]}
          text="One needle, two needle."
          error={null}
          approvals={[]}
          repo={null}
        />,
      ),
    );
    await search('needle');
    expect(find().found).toEqual({ active: 1, matches: 2 });
    expect(container.querySelector('.agent-block.folded')).toBeNull();
    expect(await stops()).toHaveLength(2);
  });

  it('leaves a folded agent closed for text that a step splits once it is open', async () => {
    const turn = crewTurn('succeeded');
    const atlas = turn.orchestration.crew[0]!;
    const before = 'The needle is found.';
    const { container } = render(
      withQueries(
        <AgentBlock
          agent={runAgent(atlas, turn.orchestration, [])}
          anchor="atlas"
          live={false}
          settled
          collapsed
          conversationId={CHAT}
          steps={[{ name: 'Run tests', done: true, startedAt: 1000, textOffset: before.length }]}
          text={`${before} Next needle.`}
          error={null}
          approvals={[]}
          repo={null}
        />,
      ),
    );
    await search('found. Next');
    expect(find().found).toEqual({ active: 0, matches: 0 });
    expect(container.querySelector('.agent-block.folded')).not.toBeNull();
    act(() => find().setText('needle'));
    await frames();
    expect(find().found?.matches).toBe(2);
    expect(await stops()).toHaveLength(2);
  });

  it('counts the replies in a workflow turn whose steps are closed, and opens both folds', async () => {
    const turn = { ...detail, activity: {}, orchestrations: { r1: STEPS } };
    const { container, getByRole } = render(
      withQueries(<WorkflowLine run={RUNS[0]!} detail={turn} orchestration={STEPS} repo={null} />),
    );
    const steps = getByRole('button', { name: 'Steps (1)' });
    expect(container.querySelector('.agent-block')).toBeNull();
    await search('needle');
    expect(find().found).toEqual({ active: 1, matches: 1 });
    expect(steps.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.agent-block.folded')).toBeNull();
    expect(await stops()).toHaveLength(1);
  });

  it.each([
    ['a report', <ReportBlock key="r" from={{ id: 'x', title: 'X' }} report={REPORT} />, []],
    ['automated turns', RUNS.map(automated), []],
    [
      'a group of rounds',
      <RoundGroups key="g" detail={detail} runs={RUNS} render={automated} />,
      [WATCH],
    ],
    [
      'quiet ticks',
      <QuietTicks
        key="q"
        tick={{ workflowId: 'w', workflowName: 'Watch' }}
        runs={RUNS}
        render={reply}
      />,
      [],
    ],
    [
      'closed details',
      <details key="d">
        <summary>More</summary>
        <Markdown text="needle needle" />
      </details>,
      [],
    ],
  ])('visits every counted match inside %s', async (_, content, watches) => {
    render(withQueries(content, watches));
    await search('needle');
    expect(find().found?.matches).toBe(2);
    expect(await stops()).toHaveLength(2);
  });
});
