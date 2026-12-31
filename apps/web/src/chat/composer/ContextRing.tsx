import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_COMPACTION_THRESHOLDS,
  advisorLabel,
  coldCacheApplies,
  contextLevel,
  type CompactionThresholds,
  type ContextLevel,
  type PromptCacheLast,
  type AdvisorUsage,
  type ConversationUsage,
  type Run,
} from '@spark-outpost/contracts';
import { usePopover } from '../../ui/use-popover.ts';
import { providerName } from '../provider-name.ts';
import { ShieldIcon } from '../../ui/icons.tsx';
import {
  contextPercent,
  costTip,
  latestContext,
  usageLine,
  type ContextReading,
} from '../../usage/format.ts';
import '../../usage/usage.css';
import { createSetupApi, setupKey } from '../../api/setup.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { CacheBadgeGlyph, CacheRow, useRingCache } from '../../usage/RingCache.tsx';
import type { CacheBadge } from '../../usage/cache-badge.ts';
import { rewriteCost } from '../../usage/cache-view.ts';
import { useCompactions, useIdleCache } from '../project/chat-cache.ts';
import { formatTokens } from './model-options.ts';

const RING = 50.27;
const SHOWN_ABOVE_PERCENT = 50;

function ringNote(level: ContextLevel, thresholds: RingSettings): string {
  const at = thresholds.compactPercent;
  if (level === 'ok') return 'Plenty of room left in this chat.';
  if (level === 'warm') {
    const action = thresholds.autoCompact ? 'compacts the chat' : 'asks about compacting';
    const early = thresholds.compactAtBreak
      ? ` From ${thresholds.warnPercent}%, this can happen after a completed plan or an opened PR, even with a warm cache.`
      : '';
    return `Getting full. Spark ${action} at ${at}%.${early}`;
  }
  return thresholds.autoCompact
    ? 'Almost full. Spark compacts the chat before your next message.'
    : 'Almost full. Spark asks before your next message whether to compact the chat.';
}

interface RingSettings extends CompactionThresholds {
  compactAtBreak: boolean;
  compactColdCache: boolean;
}

function useThresholds(): RingSettings {
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const profile = setup.data?.profile;
  if (!profile)
    return { ...DEFAULT_COMPACTION_THRESHOLDS, compactColdCache: false, compactAtBreak: false };
  return {
    warnPercent: profile.compactWarnPercent,
    compactPercent: profile.compactAtPercent,
    autoCompact: profile.autoCompact,
    compactAtBreak: profile.compactAtBreak,
    compactColdCache: profile.compactColdCache,
  };
}

export function coldCompacts(last: PromptCacheLast): string {
  return `With the same model, your next message starts from a summary, so Spark doesn’t resend all ${rewriteCost(last)}. Your transcript stays.`;
}
export const COLD_ASKS = 'Spark asks before your next message whether to start from a summary.';

function coldAction(
  last: PromptCacheLast | null,
  badge: CacheBadge | null,
  used: number,
  settings: RingSettings,
  resumesCleanly: boolean,
) {
  if (!resumesCleanly || !badge || last?.ttlSeconds == null) return null;
  if (!coldCacheApplies(used, settings.compactColdCache)) return null;
  if (badge.kind !== 'expired')
    return 'Cache expiry can trigger compaction independently of context use.';
  return settings.autoCompact ? null : COLD_ASKS;
}

function startsFromSummary(
  last: PromptCacheLast | null,
  badge: CacheBadge | null,
  used: number,
  settings: RingSettings,
  resumesCleanly: boolean,
): last is PromptCacheLast {
  return (
    resumesCleanly &&
    settings.autoCompact &&
    badge?.kind === 'expired' &&
    last?.ttlSeconds != null &&
    coldCacheApplies(used, settings.compactColdCache)
  );
}

interface ContextRingProps {
  conversationId: string;
  runs: Run[];
  provider: string | null;
  usageTotals: ConversationUsage;
  onAudit?: () => void;
}

function ringLabel(reading: ContextReading | null, percent: number): string {
  const used = reading?.used ?? 0;
  const size = reading?.size ?? 0;
  const tokens = `${formatTokens(used)} of ${formatTokens(size)} tokens`;
  if (reading) return `Context window: ${percent}% used, ${tokens}`;
  return 'Context window: no usage reported yet';
}

function chatLine(totals: ConversationUsage): string | null {
  if (totals.byProvider.length === 0) return null;
  return usageLine(totals.totalTokens || null, totals.costUsd, totals.costSource);
}

function providerLine(entry: ConversationUsage['byProvider'][number]): string {
  const parts = [
    usageLine(entry.totalTokens || null, entry.costUsd, entry.costSource) ?? 'No usage reported',
  ];
  if (entry.lastContextSize !== null) {
    parts.push(`${contextPercent(entry.lastContextUsed, entry.lastContextSize)}% context`);
  }
  return parts.join(' · ');
}

function advisorLine(entry: AdvisorUsage): string {
  const calls = `${entry.calls} ${entry.calls === 1 ? 'call' : 'calls'}`;
  return [calls, usageLine(entry.inputTokens, entry.costUsd, 'estimated')].join(' · ');
}

export function ContextRing({
  conversationId,
  runs,
  provider,
  usageTotals,
  onAudit,
}: ContextRingProps) {
  const { open, setOpen, toggle, anchorRef, panelRef } = usePopover<
    HTMLButtonElement,
    HTMLDivElement
  >();
  const panelId = useId();
  const reading = latestContext(runs, provider, useCompactions(conversationId));
  const used = reading?.used ?? 0;
  const size = reading?.size ?? 0;
  const percent = contextPercent(used, size);
  const thresholds = useThresholds();
  const level = contextLevel(percent, thresholds);
  const lastCache = useIdleCache(conversationId, provider);
  const lastRun = runs.findLast((run) => !run.parentRunId);
  const resumesCleanly = lastRun?.provider === provider && lastRun.status === 'succeeded';
  const cache = useRingCache(lastCache);
  const label = cache.badge
    ? `${ringLabel(reading, percent)}. ${cache.badge.sentence}`
    : ringLabel(reading, percent);
  const chat = chatLine(usageTotals);
  const showProviders = usageTotals.byProvider.length > 1;
  const filling = reading !== null && (percent > SHOWN_ABOVE_PERCENT || level !== 'ok');
  const live = (
    <>
      <span className="sr-only" aria-live="polite">
        {cache.announcement}
      </span>
      {cache.clock}
    </>
  );

  const showRing = filling || cache.badge !== null;

  return (
    <div className="ctxwrap">
      {showRing && (
        <>
          <button
            ref={anchorRef}
            type="button"
            className="ctxbtn"
            data-level={level}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={label}
            title={chat ? `${label}\nThis chat: ${chat}` : label}
            onClick={toggle}
          >
            <span className="ctxring">
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8" className="ring-bg" />
                <circle
                  cx="10"
                  cy="10"
                  r="8"
                  className="ring-fg"
                  style={{
                    strokeDashoffset: RING * (1 - Math.max(percent, reading ? 2 : 0) / 100),
                  }}
                />
              </svg>
              {cache.badge && <CacheBadgeGlyph badge={cache.badge} />}
            </span>
            {filling && <span className="ctxpct">{percent}% context</span>}
          </button>
          <div
            ref={panelRef}
            id={panelId}
            className={open ? 'mpop ctxpop open' : 'mpop ctxpop'}
            role="dialog"
            aria-label="Context window"
          >
            <div className="ctx-h">
              <b>Context window</b>
              <span>
                {reading
                  ? `${formatTokens(used)} of ${formatTokens(size)} tokens (${percent}%)`
                  : 'No data yet'}
              </span>
            </div>
            <div
              className="ctx-bar"
              role="img"
              aria-label={`${percent}% of the context window used`}
            >
              <i style={{ transform: `scaleX(${percent / 100})` }} />
            </div>
            <div className="ctx-legend">
              <div>
                <i className="used" />
                <span>Used by the last reply</span>
                <b>{formatTokens(used)}</b>
              </div>
              <div className="free">
                <i />
                <span>Free</span>
                <b>{formatTokens(Math.max(0, size - used))}</b>
              </div>
            </div>
            <p className={`ctx-note ${level}`}>
              {reading
                ? ringNote(level, thresholds)
                : 'Send a message to see how much of the context window it uses.'}
            </p>
            {cache.badge && (
              <CacheRow
                badge={cache.badge}
                action={coldAction(lastCache, cache.badge, used, thresholds, resumesCleanly)}
                {...(startsFromSummary(lastCache, cache.badge, used, thresholds, resumesCleanly)
                  ? { outcome: coldCompacts(lastCache) }
                  : {})}
              />
            )}
            {chat && (
              <div className="ctx-usage">
                <div title={costTip(usageTotals.costSource)}>
                  <span>This chat</span>
                  <b>{chat}</b>
                </div>
                {showProviders &&
                  usageTotals.byProvider.map((entry) => (
                    <div key={entry.provider} title={costTip(entry.costSource)}>
                      <span>{providerName(entry.provider)}</span>
                      <b>{providerLine(entry)}</b>
                    </div>
                  ))}
                {usageTotals.advisors?.map((entry) => (
                  <div key={entry.advisor}>
                    <span>{advisorLabel(entry.advisor)}</span>
                    <b>{advisorLine(entry)}</b>
                  </div>
                ))}
              </div>
            )}
            {onAudit && (
              <button
                type="button"
                className="btn ghost sm ctx-audit"
                onClick={() => {
                  setOpen(false);
                  anchorRef.current?.focus();
                  onAudit();
                }}
              >
                <ShieldIcon />
                Audit this chat
              </button>
            )}
          </div>
        </>
      )}
      {live}
    </div>
  );
}
