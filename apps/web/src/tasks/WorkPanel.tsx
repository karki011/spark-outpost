import type { ChatRailProps } from '../chat/rail/ChatRail.tsx';
import './task-card.css';
import '../ui/panel-motion.css';
import './work-panel.css';
import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { InvolvementLevel, Orchestration, Run, TaskOverview } from '@spark-outpost/contracts';
import type { CrewAgent } from '../crew/crew-model.ts';
import { GlobeIcon } from '../browser/BrowserIcons.tsx';
import { ArtifactIcon, ShieldIcon } from '../ui/icons.tsx';
import { useTooltip } from '../ui/Tooltip.tsx';
import { AdoptPullSection } from './AdoptPullSection.tsx';
import { AutonomySection } from './AutonomySection.tsx';
import { useShownAgents } from '../chat/subagents/agent-board.ts';
import { AgentsSection } from '../chat/subagents/AgentsSection.tsx';
import { TerminalWork } from '../terminal/usage/TerminalWork.tsx';
import { ThreadsPane } from './ThreadsPane.tsx';
import { TaskDetails } from './TaskDetails.tsx';
import {
  sidebarRoom,
  PLAN_PANEL_LIMITS,
  planFillsPanel,
  shownWorkTab,
  workPanelWidth,
  workTabs,
  type WorkTab,
} from './work-tabs.ts';
import { hasTodo } from '../todo/task-todo.ts';
import { planTabShows } from '../chat/plans/plan-card.ts';
import { PlanReviewContext } from '../chat/plans/plan-review.ts';
import { CloseIcon, PanelIcon } from './TaskIcons.tsx';
import { useStoredPanelWidth, type PanelWidthLimits } from '../ui/panel-width.ts';
import { useChatOnScreen } from '../conversations/on-screen.ts';
import { SIDEBAR_DEFAULT_WIDTH, useSidebarLayout } from '../conversations/sidebar-layout.tsx';
import { WORK_PANEL_LIMITS, type PanelView } from './work-panel-state.ts';
import { WorkPanelResizer } from './WorkPanelResizer.tsx';
import { PaneResizer } from '../browser/PaneResizer.tsx';
import { openingPaneWidth } from '../browser/pane-width.ts';
import { formatCost, latestContext, contextPercent } from '../usage/format.ts';
import { usePhone } from '../ui/breakpoints.ts';
import { usePhoneSheet } from '../ui/phone-sheet/use-phone-sheet.ts';
import { usePaneFocused, usePaneId } from '../chat/split/chat-pane.ts';

interface AutonomySetting {
  level: InvolvementLevel;
  focusRequest: number;
}

interface WorkPanelProps {
  sessionContext?: ChatRailProps | null | undefined;
  conversationId: string;
  task: TaskOverview | null;
  autonomy: AutonomySetting | null;
  open: boolean;
  wide: boolean;
  tab: WorkTab;
  onTab(tab: WorkTab): void;
  onClose(): void;
  onAudit?: () => void;
  orchestration?: Orchestration | null;
  agents?: readonly CrewAgent[];
  roots?: readonly string[];
  runs?: readonly Run[];
  width?: number | null;
  onWidth?: (width: number | null) => void;
  limits?: PanelWidthLimits;
  view?: PanelView;
  onView?: (view: PanelView) => void;
  browser?: ((chrome: PanelChrome) => ReactNode) | null;
  artifact?: { title: string; render: (chrome: PanelChrome) => ReactNode } | null;
  terminal?: boolean;
  threads?: boolean;
  onOpenChat?: (conversationId: string) => void;
}

export interface PanelChrome {
  views: ReactNode;
  close: ReactNode;
  setWidth: ((width: number) => void) | null;
}

interface PanelTab {
  id: PanelView;
  name: string;
}

const VIEW_ICONS: Record<PanelView, ReactNode> = {
  work: <PanelIcon />,
  browser: <GlobeIcon />,
  artifact: <ArtifactIcon />,
};

interface ViewSwitchProps {
  tabs: readonly PanelTab[];
  view: PanelView;
  onView(view: PanelView): void;
}

export const WORK_PANEL_ID = 'work-panel';

const ignoreOpen = () => undefined;

function ViewTab({ tab, view, onView }: { tab: PanelTab } & Omit<ViewSwitchProps, 'tabs'>) {
  const tip = useTooltip(tab.name);
  const panelId = usePaneId(WORK_PANEL_ID);
  return (
    <>
      <button
        type="button"
        role="tab"
        aria-label={tab.name}
        aria-selected={view === tab.id}
        aria-controls={panelId}
        tabIndex={view === tab.id ? 0 : -1}
        {...tip.triggerProps}
        onClick={() => onView(tab.id)}
      >
        {VIEW_ICONS[tab.id]}
      </button>
      {tip.tooltip}
    </>
  );
}

function ViewSwitch({ tabs, view, onView }: ViewSwitchProps) {
  return (
    <div
      className="wp-switch"
      role="tablist"
      aria-label="Panel"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const at = tabs.findIndex((tab) => tab.id === view);
        const next = (at + step + tabs.length) % tabs.length;
        onView(tabs[next]!.id);
        event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
      }}
    >
      {tabs.map((tab) => (
        <ViewTab key={tab.id} tab={tab} view={view} onView={onView} />
      ))}
    </div>
  );
}

function panelTabs(hasWork: boolean, browser: boolean, artifact: string | null): PanelTab[] {
  return [
    ...(hasWork ? [{ id: 'work' as const, name: 'Work' }] : []),
    ...(browser ? [{ id: 'browser' as const, name: 'Browser' }] : []),
    ...(artifact !== null ? [{ id: 'artifact' as const, name: artifact }] : []),
  ];
}

export function WorkPanel({
  sessionContext,
  conversationId,
  task,
  autonomy,
  open,
  wide,
  tab,
  onTab,
  onClose,
  onAudit,
  orchestration = null,
  agents = [],
  roots = [],
  runs = [],
  width = null,
  onWidth,
  limits = WORK_PANEL_LIMITS,
  view = 'work',
  onView,
  browser = null,
  artifact = null,
  terminal = false,
  threads = false,
  onOpenChat,
}: WorkPanelProps) {
  const panelId = usePaneId(WORK_PANEL_ID);
  const threadsHeading = usePaneId('threads-heading');
  const linksScope = usePaneId(conversationId);
  const listsThreads = threads && onOpenChat !== undefined;
  const hasWork = task !== null || autonomy !== null || terminal || listsThreads;
  const browsing = browser !== null && view === 'browser';
  const reading = artifact !== null && view === 'artifact';
  const wideView = browsing || reading;
  const tabs = panelTabs(hasWork, browser !== null, artifact?.title ?? null);
  const phone = usePhone();
  const sheet = useRef<HTMLElement>(null);
  const paneFocused = usePaneFocused();
  const onScreen = useChatOnScreen(conversationId) && paneFocused;
  const handle = usePhoneSheet({ sheet, onDismiss: onClose, open: open && onScreen });
  const { phase, remote } = useContext(PlanReviewContext);
  const shown = useShownAgents();
  const taskTabs = task
    ? workTabs({
        todo: !terminal || hasTodo(task) || task.recorded.some((item) => item.state !== 'waiting'),
        steps: terminal,
        threads: listsThreads,
        plan: planTabShows(task, phase),
        crew:
          !terminal || Boolean(shown?.rows.length) || (orchestration !== null && agents.length > 0),
      })
    : null;
  const taskTab = taskTabs ? shownWorkTab(taskTabs, tab) : null;
  const autonomyAsked = autonomy?.focusRequest ?? 0;
  const [autonomyShown, setAutonomyShown] = useState(autonomyAsked);
  const planTakesPanel =
    taskTab !== null && !wideView && planFillsPanel({ tab: taskTab, phone, remote });
  const autonomyWaits = autonomyAsked !== autonomyShown && planTakesPanel;
  if (autonomyAsked !== autonomyShown && !planTakesPanel) setAutonomyShown(autonomyAsked);
  const planFills = planTakesPanel && !autonomyWaits;
  const [planWidth, setPlanWidth] = useStoredPanelWidth(PLAN_PANEL_LIMITS);
  const sidebar = useSidebarLayout();
  const sized = workPanelWidth(
    planFills,
    { width: planWidth, limits: PLAN_PANEL_LIMITS, setWidth: setPlanWidth },
    { width, limits, setWidth: onWidth },
  );
  const resizable = open && sized.setWidth !== undefined && (wide || (wideView && !phone));
  const fallback = wideView
    ? openingPaneWidth(sized.limits.fallback, !wide)
    : sized.limits.fallback;
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useRef<HTMLElement>(null);
  const closeTip = useTooltip('Hide work panel');

  useEffect(() => {
    if (autonomyWaits) onTab('links');
  }, [autonomyWaits, onTab]);
  const headingHidden = useRef(planFills);
  useEffect(() => {
    headingHidden.current = planFills;
  }, [planFills]);
  useEffect(() => {
    if (open && !wide) ((headingHidden.current ? null : heading.current) ?? title.current)?.focus();
  }, [open, wide]);

  const autonomySection = autonomy && (
    <AutonomySection
      conversationId={conversationId}
      level={autonomy.level}
      initiallyOpen={task === null}
      focusRequest={autonomy.focusRequest}
    />
  );

  const context = sessionContext?.detail;
  const budget = context
    ? latestContext(context.runs, context.settings.provider, context.compactions)
    : null;
  const usage = context?.usageTotals;
  const costLabel =
    [
      budget?.used != null && budget.size != null && budget.size > 0
        ? `${contextPercent(budget.used, budget.size)}% context`
        : null,
      usage?.costUsd != null ? formatCost(usage.costUsd, usage.costSource ?? null) : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Cost';
  const showCost = task && !terminal;
  const showAudit = onAudit && !planFills;
  const views = tabs.length > 1 && onView && <ViewSwitch tabs={tabs} view={view} onView={onView} />;
  const close = (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-label="Hide work panel"
        {...closeTip.triggerProps}
        onClick={onClose}
      >
        <CloseIcon />
      </button>
      {closeTip.tooltip}
    </>
  );

  return (
    <>
      {!wide && (
        <div className={open ? 'wp-scrim on' : 'wp-scrim'} aria-hidden="true" onClick={onClose} />
      )}
      <aside
        className={`wp phone-sheet${open ? ' on' : ''}${wide ? '' : ' over'}${wideView ? ' browser' : ''}${planFills ? ' plan-wide' : ''}`}
        ref={sheet}
        id={panelId}
        aria-label="Work panel"
        data-chat-links={linksScope}
        inert={!open}
        style={
          {
            '--wp-w': `${sized.width ?? fallback}px`,
            '--wp-side': `${sidebarRoom(sidebar, SIDEBAR_DEFAULT_WIDTH)}px`,
          } as CSSProperties
        }
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !wide) onClose();
        }}
      >
        {resizable && wideView && (
          <PaneResizer
            key={view}
            label={browsing ? 'Resize browser pane' : 'Resize work panel'}
            page={browsing}
            width={sized.width}
            limits={{ ...sized.limits, fallback }}
            onWidth={sized.setWidth!}
          />
        )}
        {resizable && !wideView && (
          <WorkPanelResizer width={sized.width} onWidth={sized.setWidth!} limits={sized.limits} />
        )}
        <div className="wp-in">
          <span className="wp-grab phone-sheet-handle" aria-hidden="true" {...handle} />
          {!wideView && (
            <div className="wp-head" {...handle}>
              {views}
              <b ref={title} tabIndex={-1}>
                Session
              </b>
              {close}
            </div>
          )}
          <div
            className={wideView ? 'wp-body browser' : planFills ? 'wp-body plan-fills' : 'wp-body'}
          >
            {!wideView && !task && <AgentsSection />}
            {!wideView && !terminal && !task && (
              <AdoptPullSection conversationId={conversationId} />
            )}
            {reading ? (
              artifact.render({ views, close, setWidth: null })
            ) : browsing ? (
              browser({ views, close, setWidth: resizable ? (onWidth ?? null) : null })
            ) : task && taskTabs && taskTab ? (
              <TaskDetails
                conversationId={conversationId}
                sessionContext={sessionContext}
                task={task}
                open={open}
                wide={wide}
                tabs={taskTabs}
                current={taskTab}
                planFills={planFills}
                onTab={onTab}
                onClose={onClose}
                onAudit={onAudit}
                orchestration={orchestration}
                agents={agents}
                roots={roots}
                runs={runs}
                heading={heading}
                autonomy={autonomySection}
                terminal={terminal}
                onOpenChat={onOpenChat ?? ignoreOpen}
              />
            ) : terminal ? (
              <TerminalWork conversationId={conversationId} />
            ) : (
              <>
                {autonomySection}
                {listsThreads && (
                  <section className="wsub" aria-labelledby={threadsHeading}>
                    <h3 id={threadsHeading}>Threads</h3>
                    <ThreadsPane
                      conversationId={conversationId}
                      open={open}
                      onOpenChat={onOpenChat}
                    />
                  </section>
                )}
              </>
            )}
          </div>
          {(showAudit || showCost) && !wideView && (
            <div className="wp-foot">
              {showCost && (
                <button
                  type="button"
                  className="btn ghost sm"
                  aria-label={costLabel === 'Cost' ? 'Cost' : `Cost · ${costLabel}`}
                  aria-pressed={taskTab === 'cost'}
                  onClick={() => onTab('cost')}
                >
                  {costLabel}
                </button>
              )}
              {showAudit && (
                <button type="button" className="btn ghost sm" onClick={onAudit}>
                  <ShieldIcon />
                  Audit this session
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
