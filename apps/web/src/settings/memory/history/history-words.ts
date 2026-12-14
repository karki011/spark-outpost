import {
  providerName,
  type MemoryInventory,
  type MemoryPreview,
  type MemoryPreviewEstimate,
  type MemoryPreviewExclusion,
  type MemoryPreviewTarget,
} from '@spark-outpost/contracts';
import { countLabel } from '../../../ui/count-label.ts';
import { formatCost } from '../../../usage/format.ts';

export const HISTORY_LABEL = 'Learn from past chats';
export const HISTORY_HINT =
  'Lets Spark read past chats to find preferences worth remembering. For now this is a preview only: nothing is saved to About me or to a Spark.';
export const NO_PROVIDER = 'Connect an AI provider to preview past chats.';
export const NOTHING_SAVED =
  'Nothing has been saved. These are examples of what Spark could suggest later.';
export const NO_CANDIDATES = 'Spark found nothing worth remembering in these chats.';
export const DELETED_NOTE = 'Deleted chats are gone and are never read.';
export const NOTHING_TO_READ = 'No chats to read in this range.';
export const ALREADY_SAVED = 'Already saved';

export const RANGE_OPTIONS = [
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All history' },
];

const EXCLUSION_WORDS: Record<MemoryPreviewExclusion, string> = {
  assistant: 'The assistant’s own chat',
  terminal: 'Terminal sessions',
  builder: 'Builder and test chats',
  camp_conversation: 'Camp conversations, whose Spark can change',
  archived: 'Archived chats',
  not_typed: 'Chats with no message you typed',
  before_range: 'Chats older than the range',
  working: 'Chats with a turn running',
};

export function exclusionWords(reason: MemoryPreviewExclusion): string {
  return EXCLUSION_WORDS[reason];
}

export function targetName(target: MemoryPreviewTarget): string {
  return target.kind === 'spark' ? target.name : 'About me';
}

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function day(iso: string): string {
  return DAY.format(new Date(iso));
}

export function inventoryLine(inventory: MemoryInventory): string {
  const { chats } = inventory.coverage;
  if (chats === 0) return NOTHING_TO_READ;
  const typed = countLabel(inventory.messages, 'message');
  const span =
    inventory.oldest && inventory.newest
      ? `, from ${day(inventory.oldest)} to ${day(inventory.newest)}`
      : '';
  return `${countLabel(chats, 'chat')} with ${typed} you typed${span}.`;
}

export function readSplitLine(inventory: MemoryInventory): string | null {
  const { chats, read, left } = inventory.coverage;
  if (chats === 0) return null;
  return `Already read: ${read.toLocaleString()}. To read: ${left.toLocaleString()}.`;
}

function modelName(estimate: Pick<MemoryPreviewEstimate, 'provider' | 'modelLabel'>): string {
  if (estimate.modelLabel) return estimate.modelLabel;
  return estimate.provider ? providerName(estimate.provider) : 'your default provider';
}

export function estimateLine(estimate: MemoryPreviewEstimate): string {
  if (estimate.chats === 0) return 'Every chat in this range is already read. No model is needed.';
  const tokens = (estimate.inputTokens + estimate.outputTokens).toLocaleString();
  const requests = `${countLabel(estimate.batches, 'request')} to ${modelName(estimate)}`;
  if (estimate.costUsd === null || estimate.costBasis === null) {
    return `About ${tokens} tokens of excerpts in ${requests} · Spark has no price for this model. The agent’s own instructions add to this.`;
  }
  const cost = formatCost(estimate.costUsd);
  if (estimate.costBasis === 'recorded') {
    return `About ${cost} for ${requests}, going by what Spark recorded for earlier requests like these.`;
  }
  return `At least about ${cost} for ${requests} (about ${tokens} tokens of excerpts). The first run usually costs more, because the agent’s own instructions are sent too.`;
}

export function leavesLine(estimate: MemoryPreviewEstimate): string {
  const to = estimate.provider ? providerName(estimate.provider) : 'your AI provider';
  return `Spark sends shortened excerpts, with secrets hidden, to ${to}. It reads up to the last 30 messages of each chat.`;
}

export function progressLine(preview: MemoryPreview): string {
  const { chats, read } = preview.coverage;
  const of = `${read.toLocaleString()} of ${countLabel(chats, 'chat')} read`;
  if (preview.status === 'finished') return `Preview finished. ${of}.`;
  if (preview.status === 'stopped') return `Stopped. ${of}.`;
  if (preview.waitingOn === 'paused') return `Waiting: Spark is paused. ${of}.`;
  if (preview.waitingOn === 'no_provider') return `Waiting: no AI provider is connected. ${of}.`;
  return `Reading chats… ${of}.`;
}

export function unreadableLine(preview: MemoryPreview): string | null {
  const { unreadable } = preview.coverage;
  if (unreadable === 0) return null;
  return `${countLabel(unreadable, 'chat')} could not be read.`;
}

export function droppedLine(preview: MemoryPreview): string | null {
  const { secret, safety } = preview.dropped;
  if (secret + safety === 0) return null;
  const parts = [
    secret > 0 ? `${secret} looked like a secret` : null,
    safety > 0 ? `${safety} would loosen a safety rule` : null,
  ].filter(Boolean);
  return `Left out: ${parts.join(', ')}.`;
}

export function spentLine(preview: MemoryPreview): string | null {
  return preview.costUsd === null ? null : `Spent so far: ${formatCost(preview.costUsd)}.`;
}

export function examplesTitle(preview: MemoryPreview): string {
  const shown = preview.candidates.length;
  return shown < preview.candidateCount
    ? `Examples (${shown} of ${preview.candidateCount})`
    : `Examples (${shown})`;
}
