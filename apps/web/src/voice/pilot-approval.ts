import {
  holdsToConfirm,
  pilotBundleId,
  SPARK_ACTION_KIND,
  type Approval,
  type VoiceStatus,
  SPARK_ACTION_OPTION,
} from '@spark-outpost/contracts';
import { findOption } from '../island/use-decide.ts';

export function approvalName(status: VoiceStatus | null) {
  if (
    !status?.settings.enabled ||
    !status.settings.verifySpeaker ||
    !status.settings.wakeWord ||
    !status.speakerEnrolled ||
    status.wakeState !== 'ready'
  )
    return null;
  return status.settings.wakeName || 'Spark';
}

export function voiceApproval(approvals: readonly Approval[], runId: string, name: string) {
  const pending = approvals.filter((a) => a.runId === runId && a.status === 'pending');
  const card = pending[0];
  if (
    !card ||
    pending.length !== 1 ||
    card.kind !== SPARK_ACTION_KIND ||
    !card.payloadHash ||
    holdsToConfirm(card.payload) ||
    card.payload.truncated
  )
    return null;
  const action = card.payload.sparkAction;
  if (
    action?.action !== 'mac_use_app' ||
    !action.pilot ||
    (action.pilotIntent !== 'open_app' && action.pilotIntent !== 'read_app') ||
    pilotBundleId(action.app)?.toLowerCase() !== action.bundleId.toLowerCase()
  )
    return null;
  const option = findOption(card, 'allow_once');
  if (option?.optionId !== SPARK_ACTION_OPTION.confirm) return null;
  const read = action.pilotIntent === 'read_app';
  return {
    name,
    id: card.id,
    runId,
    read,
    app: action.app,
    decision: { optionId: option.optionId, payloadHash: card.payloadHash, scope: 'once' as const },
  };
}

export type VoiceCard = NonNullable<ReturnType<typeof voiceApproval>>;
export { challengeMs, confirms, isPilotConfirmation } from '@spark-outpost/contracts';
export function challengeFor(card: VoiceCard) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => 1 + (b % 9)).join(' ');
  return {
    phrase: `Allow ${card.read ? 'reading' : 'opening'} ${card.app} code ${code}`,
    start: performance.now(),
  };
}
