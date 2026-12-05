import type { MeetingModelRunsOn, ProviderId } from '@spark-outpost/contracts';
import { assistantPick } from '../companion/assistant-model.ts';
import { cardFor } from '../model-cards/cards.ts';
import type { OfferedModel } from '../providers/fast-tier.ts';

export interface QuestionsModelInput {
  provider: ProviderId;
  pick: { id: string; label: string | null } | null;
  effort: string | null;
  offered: readonly OfferedModel[];
  efforts: readonly string[];
}

export function meetingQuestionsOn(input: QuestionsModelInput): MeetingModelRunsOn {
  const { provider, pick, effort, offered, efforts } = input;
  if (pick) return { provider, model: pick.id, modelLabel: pick.label, effort };
  const fast = assistantPick(
    { modelChoice: 'fast', model: null, effort },
    provider,
    offered,
    efforts,
  );
  const option = offered.find((model) => model.id === fast.model);
  if (!option) return { provider, model: null, modelLabel: null, effort };
  return {
    provider,
    model: option.id,
    modelLabel: cardFor(option, provider)?.label ?? option.label ?? null,
    effort: fast.effort,
  };
}
