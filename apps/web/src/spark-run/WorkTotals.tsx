import type { ReactNode } from 'react';
import type { SparkRunTotals, WorkHistoryEntry } from '@spark-outpost/contracts';
import { formatElapsed } from '../ui/elapsed.ts';
import { formatCost, formatTokens, fullTime, historyLine } from './spark-run-model.ts';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

export function Totals({ totals }: { totals: SparkRunTotals }) {
  const tokens = formatTokens(totals.tokens.total);
  const cost = formatCost(totals.costUsd, null);
  return (
    <section aria-labelledby="sr-totals-title">
      <h4 id="sr-totals-title" className="sr-sub">
        Totals
      </h4>
      <dl className="sr-facts-list">
        <Fact label="Runs">{totals.runs}</Fact>
        {totals.workingMs !== null && (
          <Fact label="Working time">{formatElapsed(totals.workingMs)}</Fact>
        )}
        {tokens && <Fact label="Tokens">{tokens}</Fact>}
        {cost && <Fact label="Cost">{cost}</Fact>}
        {totals.toolCalls !== null && <Fact label="Tool calls">{totals.toolCalls}</Fact>}
        <Fact label="Cards asked">
          {totals.cardsAsked}
          {totals.cardsAsked > 0 && ` (waited ${formatElapsed(totals.cardWaitMs)})`}
        </Fact>
        {totals.filesChanged !== null && <Fact label="Files changed">{totals.filesChanged}</Fact>}
        <Fact label="Pull requests opened">{totals.pullRequestsOpened}</Fact>
      </dl>
    </section>
  );
}

export function History({ entries }: { entries: readonly WorkHistoryEntry[] }) {
  const newestFirst = [...entries].reverse();
  return (
    <section aria-labelledby="sr-history-title">
      <h4 id="sr-history-title" className="sr-sub">
        History
      </h4>
      {newestFirst.length === 0 ? (
        <p className="sr-quiet">Nothing yet.</p>
      ) : (
        <ol className="sr-history">
          {newestFirst.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <span>{historyLine(entry)}</span>
              <time dateTime={entry.at}>{fullTime(entry.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
