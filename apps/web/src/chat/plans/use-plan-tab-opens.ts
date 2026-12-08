import { useContext, useEffect, useRef } from 'react';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { usePanelDocks } from '../../tasks/work-panel-state.ts';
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
  const seen = useRef<PlanSeen | null>(null);
  const chat = detail.conversation.id;
  const hasPlan = detail.tasks.some((task) => task.hasPlan === true);
  useEffect(() => {
    const before = seen.current;
    const now = { chat, hasPlan };
    seen.current = now;
    if (planAppeared(before, now) && docks && openPlan && opensOnce(chat)) openPlan();
  }, [chat, hasPlan, docks, openPlan]);
}
