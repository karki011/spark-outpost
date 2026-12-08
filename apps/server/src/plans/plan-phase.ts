import {
  isTerminalRunStatus,
  type PlanPhase,
  type RunMode,
  type RunStatus,
} from '@spark-outpost/contracts';
import { PLAN_MODE_ID } from './plan-mode.ts';
import { agentHoldsThePlan, planCommandText } from './simple-plan-turn.ts';

export interface PlanPhaseFacts {
  ordinaryChat: boolean;
  hasProject: boolean;
  status: RunStatus | null;
  provider: string | null;
  runMode: RunMode | null;
  agentMode: string | null;
  request: string | null;
  pendingPlan: boolean;
}

function sessionPlans(facts: PlanPhaseFacts): boolean {
  if (!facts.provider || !facts.hasProject) return false;
  if (agentHoldsThePlan(facts.provider)) {
    return facts.runMode === 'do' && facts.agentMode === PLAN_MODE_ID;
  }
  if (facts.runMode !== 'ask') return false;
  return facts.agentMode === PLAN_MODE_ID || planCommandText(facts.request ?? '') !== null;
}

export function planPhase(facts: PlanPhaseFacts): PlanPhase | null {
  if (!facts.ordinaryChat || !facts.status || isTerminalRunStatus(facts.status)) return null;
  if (facts.pendingPlan) return 'ready';
  if (facts.status === 'queued') return null;
  return sessionPlans(facts) ? 'planning' : null;
}
