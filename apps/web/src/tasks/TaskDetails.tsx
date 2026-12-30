import { SessionContext, type ChatRailProps } from '../chat/rail/ChatRail.tsx';
import { useQuery } from '@tanstack/react-query';
import { useContext, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import {
  isTerminalRunStatus,
  type AgreedPlans,
  type Orchestration,
  type Run,
  type TaskOverview,
} from '@spark-outpost/contracts';
import type { CrewAgent } from '../crew/crew-model.ts';
import { pieceLabels } from '../crew/piece-labels.ts';
import { openAgentTv } from '../crew/agent-tv-store.ts';
import { AgentsSection } from '../chat/subagents/AgentsSection.tsx';
import { useShownAgents } from '../chat/subagents/agent-board.ts';
import { AdoptPullSection } from './AdoptPullSection.tsx';
import { ChangesPane } from './ChangesPane.tsx';
import { CostPane } from './CostPane.tsx';
import { CrewPane } from './CrewPane.tsx';
import { LinksPane } from './LinksPane.tsx';
import { PlanPane } from './PlanPane.tsx';
import { cardPlanAsked, usePlanAsked } from './plan-shown.ts';
import { ThreadsPane } from './ThreadsPane.tsx';
import { TodoPane } from './TodoPane.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createTaskApi, taskKeys } from './task-api.ts';
import { TerminalCost } from '../terminal/usage/TerminalCost.tsx';
import { TerminalSteps } from '../terminal/usage/TerminalSteps.tsx';
import { WaitingItems, type PlanWaits } from './TaskList.tsx';
import { hasTodo, todoPercent } from '../todo/task-todo.ts';
import type { WorkTab } from './work-tabs.ts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton, type SkeletonShape } from '../ui/loading/Skeleton.tsx';
import { OpenPlanContext } from '../chat/plans/PlanSavedLine.tsx';
import { usePhone } from '../ui/breakpoints.ts';
import { PlanReviewContext } from '../chat/plans/plan-review.ts';
import { useChatPane } from '../chat/split/chat-pane.ts';

const PANE_SHAPES: Record<WorkTab, SkeletonShape> = {
  todo: 'list',
  steps: 'list',
  threads: 'cards',
  plan: 'lines',
  crew: 'list',
  links: 'list',
  changes: 'list',
  cost: 'cards',
};

const NO_DETAIL: ReadonlySet<WorkTab> = new Set(['todo', 'steps', 'threads', 'changes', 'crew']);

const tabNames: Record<WorkTab, string> = {
  todo: 'To-do',
  steps: 'Steps',
  threads: 'Threads',
  plan: 'Plan',
  crew: 'Crew',
  links: 'Links',
  changes: 'Changes',
  cost: 'Cost',
};

const sessionNames = { ...tabNames, todo: 'Overview', crew: 'Agents', links: 'Resources' };

const TAB_STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

function tabAfterKey(tabs: readonly WorkTab[], current: WorkTab, key: string): WorkTab | null {
  if (key === 'Home') return tabs[0]!;
  if (key === 'End') return tabs.at(-1)!;
  const step = TAB_STEPS[key];
  if (!step) return null;
  return tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length]!;
}

function statusPill(task: TaskOverview): { className: string; label: string } {
  if (task.summary.waiting > 0) return { className: 'spill rev', label: 'Needs you' };
  if (task.summary.runState === 'working') return { className: 'spill prog', label: 'Working' };
  if (task.summary.runState === 'stopped') return { className: 'spill bad', label: 'Stopped' };
  if (task.summary.done < task.summary.total) {
    return { className: 'spill', label: 'Not finished' };
  }
  return { className: 'spill ok', label: 'Done' };
}

function orchestrationPill(
  orchestration: Orchestration,
  task: TaskOverview,
): { className: string; label: string } {
  if (task.summary.waiting > 0) return { className: 'spill rev', label: 'Needs you' };
  if (orchestration.status === 'succeeded') return { className: 'spill ok', label: 'Done' };
  if (isTerminalRunStatus(orchestration.status))
    return { className: 'spill bad', label: 'Stopped' };
  return { className: 'spill prog', label: 'Working' };
}

const NO_PLANS: AgreedPlans = { documents: [], staleFiles: [] };

interface TaskDetailsProps {
  sessionContext?: ChatRailProps | null | undefined;
  conversationId: string;
  task: TaskOverview;
  open: boolean;
  wide: boolean;
  tabs: readonly WorkTab[];
  current: WorkTab;
  planFills: boolean;
  onTab(tab: WorkTab): void;
  onClose(): void;
  onAudit?: (() => void) | undefined;
  orchestration: Orchestration | null;
  agents: readonly CrewAgent[];
  roots: readonly string[];
  runs: readonly Run[];
  heading: Ref<HTMLHeadingElement>;
  autonomy: ReactNode;
  terminal?: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function TaskDetails({
  sessionContext,
  conversationId,
  task,
  open,
  wide,
  tabs,
  current,
  planFills,
  onTab: setTab,
  onClose,
  onAudit,
  orchestration,
  agents,
  roots,
  runs,
  heading,
  autonomy,
  terminal = false,
  onOpenChat,
}: TaskDetailsProps) {
  const { idSuffix } = useChatPane();
  const taskApi = usePlaceApi(createTaskApi);
  const detail = useQuery({
    queryKey: taskKeys.task(task.id),
    queryFn: () => taskApi.get(task.id),
    enabled: open,
  });
  const cardPlan = cardPlanAsked(usePlanAsked(conversationId), detail.data !== undefined);
  const listed = hasTodo(task);
  const { phase, approvals, remote } = useContext(PlanReviewContext);
  const openPlan = useContext(OpenPlanContext);
  const [answering, setAnswering] = useState<string | null>(null);
  const phone = usePhone();
  const planShown = current === 'plan' && (cardPlan || phase === 'planning');
  const waits = !detail.data && !(planShown && !detail.isError);
  const waitingPlans = approvals.filter(
    (approval) => approval.status === 'pending' && Boolean(approval.payload.plan),
  );
  const planWaits: PlanWaits | undefined =
    openPlan && !remote && !phone
      ? {
          ids: new Set(waitingPlans.map((approval) => approval.id)),
          answering,
          open: (approvalId) => {
            const asked = waitingPlans.find((approval) => approval.id === approvalId);
            openPlan(approvalId, asked?.payload.plan ?? undefined);
          },
        }
      : undefined;
  const pill = orchestration ? orchestrationPill(orchestration, task) : statusPill(task);

  const shown = useShownAgents();
  const primary: readonly WorkTab[] = terminal ? tabs : ['todo', 'crew', 'changes', 'links'];
  const selected = primary.includes(current) ? current : null;
  const anchor = selected ?? (current === 'threads' ? 'crew' : 'todo');
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = tabAfterKey(primary, anchor, event.key);
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`wtab-${next}${idSuffix}`)?.focus();
  };

  return (
    <>
      <div className="wtabs" role="tablist" aria-label="Task details">
        {primary.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`wtab-${id}${idSuffix}`}
            aria-selected={selected === id}
            aria-controls={`wpane${idSuffix}`}
            tabIndex={anchor === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={onTabKey}
          >
            {terminal ? tabNames[id] : sessionNames[id]}
          </button>
        ))}
      </div>
      <WaitingItems
        items={task.recorded}
        roots={roots}
        plan={planWaits}
        {...(wide ? {} : { onReview: onClose })}
      />
      {(terminal || ['todo', 'links', 'cost'].includes(current)) && (
        <section className="wtask">
          <div className="wt-h">
            <h2 ref={heading} tabIndex={-1}>
              {listed ? 'To-do' : 'This chat'}
            </h2>
            {(listed || orchestration) && <span className={pill.className}>{pill.label}</span>}
          </div>
          {task.summary.text && <p className="wprog">{task.summary.text}</p>}
          {listed && (
            <div
              className="wbar"
              role="progressbar"
              aria-label="To-do progress"
              aria-valuemin={0}
              aria-valuemax={task.summary.total}
              aria-valuenow={task.summary.done}
            >
              <i style={{ transform: `scaleX(${todoPercent(task) / 100})` }} />
            </div>
          )}
        </section>
      )}
      {autonomy}
      {!terminal && (
        <div className="session-actions">
          {tabs
            .filter((id) => !primary.includes(id) && id !== 'cost')
            .reverse()
            .map((id) => (
              <button
                type="button"
                key={id}
                className="btn ghost xs"
                aria-pressed={current === id}
                onClick={() => setTab(id)}
              >
                {tabNames[id]}
              </button>
            ))}
        </div>
      )}
      <div
        className="wpane"
        id={`wpane${idSuffix}`}
        role={selected ? 'tabpanel' : 'group'}
        aria-labelledby={selected ? `wtab-${selected}${idSuffix}` : undefined}
        aria-label={selected ? undefined : tabNames[current]}
      >
        {current === 'todo' && (
          <TodoPane
            taskId={task.id}
            todo={task.todo}
            recorded={task.recorded}
            detail={detail.data}
            roots={roots}
          />
        )}
        {current === 'todo' && Boolean(shown?.rows.length || agents.length) && (
          <div className="wsec">
            <button className="btn ghost sm" type="button" onClick={() => setTab('crew')}>
              View agents · {(shown?.rows.length ?? 0) + agents.length}
            </button>
          </div>
        )}
        {open && current === 'todo' && sessionContext && (
          <SessionContext context={sessionContext} section="summary" />
        )}
        {current === 'crew' && (
          <>
            {shown?.rows.length || agents.length ? (
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => openAgentTv(conversationId)}
              >
                Agent TV
              </button>
            ) : null}
            <AgentsSection />
            {!shown?.rows.length && !agents.length && (
              <p className="wsec">No subagents in this chat.</p>
            )}
          </>
        )}
        {current === 'crew' && orchestration && agents.length > 0 && (
          <CrewPane agents={agents} labels={pieceLabels(orchestration)} />
        )}
        {current === 'threads' && (
          <ThreadsPane conversationId={conversationId} open={open} onOpenChat={onOpenChat} />
        )}
        {current === 'steps' && <TerminalSteps conversationId={conversationId} />}
        {current === 'cost' && terminal && <TerminalCost conversationId={conversationId} />}
        {current === 'plan' && (detail.data?.agreedPlans || planShown) && (
          <PlanPane
            plans={detail.data?.agreedPlans ?? NO_PLANS}
            conversationId={conversationId}
            onAnswering={setAnswering}
            fills={planFills}
          />
        )}
        {open && !NO_DETAIL.has(current) && waits && (
          <div className="wsec">
            <QueryWait query={detail} what={`the ${tabNames[current].toLowerCase()}`}>
              <Skeleton label={`Opening ${tabNames[current]}`} shape={PANE_SHAPES[current]} />
            </QueryWait>
          </div>
        )}
        {current === 'links' && detail.data && (
          <LinksPane
            taskId={task.id}
            conversationId={conversationId}
            links={detail.data.links}
            onOpenChat={onOpenChat}
          />
        )}
        {open && current === 'links' && !terminal && (
          <>
            <AdoptPullSection conversationId={conversationId} />
            {sessionContext && <SessionContext context={sessionContext} section="resources" />}
          </>
        )}
        {open && current === 'changes' && (
          <ChangesPane
            remote={remote}
            key={task.id}
            taskId={task.id}
            conversationId={conversationId}
            runs={detail.data?.runs ?? []}
          />
        )}
        {current === 'cost' && detail.data && (
          <CostPane
            task={detail.data}
            runs={runs}
            agents={agents}
            onAudit={onAudit}
            conversationId={conversationId}
          />
        )}
      </div>
    </>
  );
}
