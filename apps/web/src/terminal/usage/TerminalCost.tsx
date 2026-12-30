import './terminal-usage.css';
import { useQuery } from '@tanstack/react-query';
import {
  reportedSessionTotal,
  reportedTotalNote,
  usageOriginLabel,
  type NativeTerminalUsage,
} from '@spark-outpost/contracts';
import { formatTokens } from '../../chat/composer/model-options.ts';
import { CacheRebuildNote } from '../../usage/CacheRebuildNote.tsx';
import { cacheHitText } from '../../usage/cache-view.ts';
import { formatCost } from '../../usage/format.ts';
import { TerminalLimits } from './TerminalLimits.tsx';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { createTerminalLive } from '../terminal-live.ts';
import { terminalUsageQuery } from './terminal-usage-api.ts';
import { durationText } from './step-rows.ts';
import { estimateTotal, turnsCacheHit, turnUsageText } from './turn-usage-text.ts';

function ReportedTotal({ usage }: { usage: NativeTerminalUsage }) {
  const several = usage.reported.length > 1;
  const total = reportedSessionTotal(usage.reported);
  return (
    <section className="tu-reported" aria-label="Session total">
      <div className="wsec-h">
        <h3>Session total</h3>
        <span>{reportedTotalNote(usage.provider, usage.reported, usage.stopped)}</span>
      </div>
      {total !== null && several && (
        <p className="tu-total">
          <b>{formatCost(total)}</b>
          <small> {usage.reported.length} CLI sessions</small>
        </p>
      )}
      {usage.reported.map((reported, index) => (
        <div key={reported.nativeSessionId} className="tu-cli">
          <p className={several ? 'tu-total part' : 'tu-total'}>
            <b>{formatCost(reported.costUsd)}</b>
            {several && <small> CLI session {index + 1}</small>}
          </p>
          <ul className="tu-models" aria-label="Session total by model">
            {reported.models.map((model) => (
              <li key={model.model}>
                <span className="tu-name">{model.model}</span>
                <span>
                  in {formatTokens(model.input)} · out {formatTokens(model.output)}
                </span>
                <span className="tu-cost">
                  {model.costUsd === null ? 'unknown' : formatCost(model.costUsd)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function TerminalCost({ conversationId }: { conversationId: string }) {
  const terminalLive = usePlaceApi(createTerminalLive);
  const usage = useQuery(terminalUsageQuery(terminalLive, conversationId));
  if (!usage.data) return null;
  const { turns, provider } = usage.data;
  const estimate = estimateTotal(turns);
  const hit = turnsCacheHit(turns, provider);
  const allReported = turns.every(
    (turn) => turn.costUsd === null || turn.costSource === 'reported',
  );
  return (
    <div className="wsec tu-cost-pane">
      <div className="wsec-h">
        <h3>By turn</h3>
        <span>
          {estimate === null
            ? 'no estimate yet'
            : allReported
              ? `${formatCost(estimate, 'reported')} ${usageOriginLabel('reported', provider)}`
              : `${formatCost(estimate, 'estimated')} estimated from tokens`}
        </span>
      </div>
      {hit !== null && (
        <p className="tu-hit">
          Cache hit <b>{cacheHitText(hit)}</b>
        </p>
      )}
      {turns.length === 0 ? (
        <p className="wnote first">No turns yet.</p>
      ) : (
        <ol className="tu-turns" aria-label="Usage by turn">
          {turns.map((turn, index) => {
            const text = turnUsageText(turn, provider);
            return (
              <li key={turn.runId}>
                <span className="tu-name">
                  Turn {index + 1}
                  {turn.model && <small> · {turn.model}</small>}
                  {turn.durationMs !== null && <small> · {durationText(turn.durationMs)}</small>}
                </span>
                <span className="tu-cost">
                  {text.cost}
                  {text.origin && <small> {text.origin}</small>}
                </span>
                <span className="tu-tokens" title={text.detail ?? undefined}>
                  {text.tokens}
                  {text.detail && <small> · {text.detail}</small>}
                </span>
                <CacheRebuildNote
                  rebuild={usage.data.promptCache?.rebuilds[turn.runId]}
                  className="tu-rebuild"
                />
              </li>
            );
          })}
        </ol>
      )}
      <ReportedTotal usage={usage.data} />
      <TerminalLimits measure={usage.data.measure} />
      <p className="wnote">
        While Spark&apos;s mod is loaded in a Claude Code session, turn figures come from Claude
        Code as each request finishes. Otherwise they are a lower bound: they count only the replies
        the agent wrote to its session file. The session total is the agent&apos;s own figure and is
        never added to them.
      </p>
    </div>
  );
}
