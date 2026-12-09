import type { PanelWidthLimits } from '../ui/panel-width.ts';

export type WorkTab =
  'todo' | 'steps' | 'sub-chats' | 'plan' | 'crew' | 'links' | 'changes' | 'cost';

export interface WorkTabFacts {
  todo: boolean;
  steps: boolean;
  subChats: boolean;
  plan: boolean;
  crew: boolean;
}

export function workTabs(facts: WorkTabFacts): WorkTab[] {
  return [
    ...(facts.todo ? (['todo'] as const) : []),
    ...(facts.steps ? (['steps'] as const) : []),
    ...(facts.subChats ? (['sub-chats'] as const) : []),
    ...(facts.plan ? (['plan'] as const) : []),
    ...(facts.crew ? (['crew'] as const) : []),
    'links',
    'changes',
    'cost',
  ];
}

export function shownWorkTab(tabs: readonly WorkTab[], asked: WorkTab): WorkTab {
  return tabs.includes(asked) ? asked : tabs[0]!;
}

export interface PlanFillFacts {
  tab: WorkTab;
  phone: boolean;
  remote: boolean;
}

export function planFillsPanel({ tab, phone, remote }: PlanFillFacts): boolean {
  return tab === 'plan' && !phone && !remote;
}

export const PLAN_PANEL_LIMITS: PanelWidthLimits = {
  key: 'spark-outpost.work-panel.plan-width',
  min: 340,
  max: 960,
  fallback: 640,
};

export interface PanelWidthChoice {
  width: number | null;
  limits: PanelWidthLimits;
  setWidth: ((width: number | null) => void) | undefined;
}

export interface SidebarRoomFacts {
  collapsed: boolean;
  width: number | null;
}

export function sidebarRoom(sidebar: SidebarRoomFacts | null, fallback: number): number {
  if (!sidebar || sidebar.collapsed) return 0;
  return sidebar.width ?? fallback;
}

export function workPanelWidth(
  planFills: boolean,
  plan: PanelWidthChoice,
  other: PanelWidthChoice,
): PanelWidthChoice {
  return planFills ? plan : other;
}

export function hidesWaitingRow(
  approvalId: string | null,
  answeringInPlanTab: string | null,
): boolean {
  return approvalId !== null && approvalId === answeringInPlanTab;
}
