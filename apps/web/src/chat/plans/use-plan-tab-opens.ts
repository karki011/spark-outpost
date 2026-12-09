import { useContext, useEffect, useRef } from 'react';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { usePanelDocks } from '../../tasks/work-panel-state.ts';
import { PlanReviewContext } from './plan-review.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

export interface PlanSeen {
  chat: string;
  hasPlan: boolean;
}

export function planAppeared(before: PlanSeen | null, now: PlanSeen): boolean {
  return before !== null && before.chat === now.chat && !before.hasPlan && now.hasPlan;
}

const opened = new Set<string>();

export function opensOnce(chat: string, seen: Set<string> = opened): boolean {
  if (seen.has(chat)) return false;
  seen.add(chat);
  return true;
}

export function usePlanTabOpens(detail: ConversationDetail): void {
  const openPlan = useContext(OpenPlanContext);
  const docks = usePanelDocks();
  const { panelTaken } = useContext(PlanReviewContext);
  const seen = useRef<PlanSeen | null>(null);
  const chat = detail.conversation.id;
  const hasPlan = openPlan !== null;
  useEffect(() => {
    const before = seen.current;
    const now = { chat, hasPlan };
    seen.current = now;
    if (!planAppeared(before, now) || !docks || panelTaken || !openPlan) return;
    if (opensOnce(chat)) openPlan();
  }, [chat, hasPlan, docks, panelTaken, openPlan]);
}
