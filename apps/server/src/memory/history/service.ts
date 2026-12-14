import {
  MEMORY_PREVIEW_RANGE_DAYS,
  type MemoryHistoryState,
  type MemoryInventory,
  type MemoryPreview,
  type MemoryPreviewChoice,
} from '@spark-outpost/contracts';
import { digestModelFor } from '../../digest/service.ts';
import { cardFor } from '../../model-cards/cards.ts';
import { hasConnectedProvider, recordedLabelCost } from '../../persistence/chat-suggestions.ts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { hiddenRunProvider } from '../../persistence/hidden-run-provider.ts';
import {
  previewCoverage,
  previewDestinations,
  previewTypedMessages,
  previewUnreadText,
  type PreviewScope,
} from '../../persistence/memory-preview-chats.ts';
import {
  deletePreview,
  finishPreview,
  memoryHistoryEnabled,
  movePreview,
  previewRunState,
  replacePreview,
  setMemoryHistoryEnabled,
  storedPreview,
  type StoredPreview,
} from '../../persistence/memory-preview.ts';
import { setMemoryReviewEnabled } from '../../persistence/memory-review.ts';
import { sparkPaused } from '../../persistence/spark-pause.ts';
import {
  REVIEW_BATCH,
  REVIEW_INPUT_MAX_CHARS,
  REVIEW_MESSAGES_PER_CHAT,
  REVIEW_PROMPT_FIXED_CHARS,
  REVIEW_TYPED_CHARS,
} from '../../suggestions/review-prompt.ts';
import { derivePreviewCandidates, previewCandidates } from './candidates.ts';
import { estimatePreview } from './estimate.ts';

const DAY_MS = 24 * 3_600_000;

export class MemoryHistoryOffError extends Error {
  constructor() {
    super('Turn on Learn from past chats first.');
  }
}

function sinceFor(choice: MemoryPreviewChoice, now: Date): Date | null {
  return choice.range === 'all'
    ? null
    : new Date(now.getTime() - MEMORY_PREVIEW_RANGE_DAYS * DAY_MS);
}

async function reader(db: Db, workspaceId: string) {
  const provider = await hiddenRunProvider(db, workspaceId);
  if (!provider) return { provider: null, model: null, modelLabel: null, price: null };
  const model = await digestModelFor(db, workspaceId, provider);
  const card = model.model ? cardFor({ id: model.model, label: model.label }, provider) : null;
  return { provider, model: model.model, modelLabel: model.label, price: card?.price ?? null };
}

async function costReader(db: Db, workspaceId: string) {
  const read = await reader(db, workspaceId);
  const recorded = read.provider
    ? await recordedLabelCost(db, workspaceId, read.provider, read.model)
    : null;
  return { ...read, recorded };
}

export async function memoryInventory(
  db: Db,
  workspaceId: string,
  choice: MemoryPreviewChoice,
  now = new Date(),
): Promise<MemoryInventory> {
  const scope: PreviewScope = {
    workspaceId,
    since: sinceFor(choice, now),
    includeArchived: choice.includeArchived,
  };
  const [coverage, destinations, typed, unread, read] = await Promise.all([
    previewCoverage(db, scope),
    previewDestinations(db, scope),
    previewTypedMessages(db, scope),
    previewUnreadText(db, scope, REVIEW_MESSAGES_PER_CHAT, REVIEW_TYPED_CHARS),
    costReader(db, workspaceId),
  ]);
  return {
    range: choice.range,
    includeArchived: choice.includeArchived,
    coverage,
    messages: typed.messages,
    oldest: typed.oldest?.toISOString() ?? null,
    newest: typed.newest?.toISOString() ?? null,
    destinations,
    estimate: estimatePreview({
      unread,
      batchChats: REVIEW_BATCH,
      batchChars: REVIEW_INPUT_MAX_CHARS,
      promptChars: REVIEW_PROMPT_FIXED_CHARS,
      provider: read.provider,
      modelLabel: read.modelLabel,
      price: read.price,
      recorded: read.recorded,
    }),
  };
}

export async function runningPreview(db: Db, workspaceId: string): Promise<StoredPreview | null> {
  if (!(await memoryHistoryEnabled(db, workspaceId))) return null;
  const preview = await storedPreview(db, workspaceId);
  return preview?.status === 'running' ? preview : null;
}

export async function settlePreview(db: Db, workspaceId: string): Promise<void> {
  const preview = await storedPreview(db, workspaceId);
  if (!preview || preview.status === 'finished') return;
  await derivePreviewCandidates(db, preview);
  if (preview.status !== 'running') return;
  const [coverage, run] = await Promise.all([
    previewCoverage(db, preview),
    previewRunState(db, preview.id),
  ]);
  if (coverage.left > 0 || run.running) return;
  await finishPreview(db, preview.id, coverage);
}

async function previewView(db: Db, preview: StoredPreview, hasProvider: boolean) {
  const [live, run, candidates, paused] = await Promise.all([
    preview.result ? null : previewCoverage(db, preview),
    previewRunState(db, preview.id),
    previewCandidates(db, preview.id),
    sparkPaused(db, preview.workspaceId),
  ]);
  const running = preview.status === 'running';
  const waitingOn =
    !running || run.running ? null : !hasProvider ? 'no_provider' : paused ? 'paused' : null;
  const view: MemoryPreview = {
    id: preview.id,
    range: preview.range,
    includeArchived: preview.includeArchived,
    since: preview.since?.toISOString() ?? null,
    status: preview.status,
    startedAt: preview.createdAt.toISOString(),
    finishedAt: preview.finishedAt?.toISOString() ?? null,
    reading: running && run.running,
    waitingOn,
    error: running ? run.error : null,
    coverage: preview.result ??
      live ?? { chats: 0, read: 0, unreadable: 0, left: 0, exclusions: [] },
    candidateCount: candidates.count,
    candidates: candidates.examples,
    dropped: candidates.dropped,
    costUsd: run.costUsd,
  };
  return view;
}

export async function memoryHistoryState(db: Db, workspaceId: string): Promise<MemoryHistoryState> {
  const [available, enabled, read, preview] = await Promise.all([
    hasConnectedProvider(db, workspaceId),
    memoryHistoryEnabled(db, workspaceId),
    reader(db, workspaceId),
    storedPreview(db, workspaceId),
  ]);
  return {
    available,
    enabled,
    provider: read.provider,
    modelLabel: read.modelLabel,
    preview: preview ? await previewView(db, preview, available && read.provider !== null) : null,
  };
}

export async function setMemoryHistory(db: Db, workspaceId: string, enabled: boolean) {
  await withTransaction(db, async (client) => {
    await setMemoryHistoryEnabled(client, workspaceId, enabled);
    if (enabled) return;
    await movePreview(client, workspaceId, 'running', 'stopped');
    await setMemoryReviewEnabled(client, workspaceId, false, new Date());
  });
}

export async function startPreview(
  db: Db,
  workspaceId: string,
  choice: MemoryPreviewChoice,
  now = new Date(),
): Promise<void> {
  if (!(await memoryHistoryEnabled(db, workspaceId))) throw new MemoryHistoryOffError();
  const scope = {
    workspaceId,
    since: sinceFor(choice, now),
    includeArchived: choice.includeArchived,
  };
  await withTransaction(db, (client) => replacePreview(client, scope, choice.range));
  await settlePreview(db, workspaceId);
}

export async function stopPreview(db: Db, workspaceId: string): Promise<void> {
  await movePreview(db, workspaceId, 'running', 'stopped');
}

export async function resumePreview(db: Db, workspaceId: string): Promise<void> {
  if (!(await memoryHistoryEnabled(db, workspaceId))) throw new MemoryHistoryOffError();
  await movePreview(db, workspaceId, 'stopped', 'running');
  await settlePreview(db, workspaceId);
}

export async function clearPreview(db: Db, workspaceId: string): Promise<void> {
  await deletePreview(db, workspaceId);
}
