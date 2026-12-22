import './threads.css';
import { useId, useState } from 'react';
import {
  ALSO_SAID,
  CHECK_LABEL,
  checkedFooter,
  checkVerdictLine,
  findingText,
  NONE_STATED,
  REPORT_FOOTER,
  REPORT_FOR,
  reportStatus,
  shownChatTitle,
  SUGGESTED_THREADS,
  type ReportCheck,
  type ThreadReport,
  type ThreadStatus,
  type ThreadSuggestion,
} from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { pullRequestFact } from '../../tasks/threads-pane.ts';
import { ChevronIcon } from '../../ui/icons.tsx';
import { ReviewMarkdown } from '../markdown/ReviewMarkdown.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { useOpenThread } from '../split/open-thread.ts';
import { SuggestedThreads } from './SuggestedThreads.tsx';

function BranchRecord({ report }: { report: ThreadReport }) {
  const pull = report.pullRequest;
  const facts = [
    report.committed ? 'committed' : 'not committed',
    report.pushed ? 'pushed' : 'not pushed',
  ];
  return (
    <p className="sc-report-record">
      {report.branch ? <code>{report.branch}</code> : 'No branch'}
      {` · ${facts.join(' · ')} · `}
      {pull ? (
        <>
          <a
            href={pull.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Pull request ${pull.number}`}
          >
            #{pull.number}
          </a>
          {` · ${pullRequestFact(pull)}`}
        </>
      ) : (
        pullRequestFact(null)
      )}
    </p>
  );
}

function CheckPart({ check }: { check: ReportCheck | undefined }) {
  if (!check) return null;
  const listed = [...check.open, ...check.others];
  return (
    <>
      <dt>{CHECK_LABEL}</dt>
      <dd>
        <p>{checkVerdictLine(check)}</p>
        {listed.length > 0 && (
          <ReviewMarkdown text={listed.map((finding) => `- ${findingText(finding)}`).join('\n')} />
        )}
      </dd>
    </>
  );
}

function Section({ label, text }: { label: string; text: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <ReviewMarkdown text={text.trim() || NONE_STATED} />
      </dd>
    </>
  );
}

interface ViewThreadProps {
  threadId: string;
  title: string;
  campChatId: string | null;
  onOpenChat: (conversationId: string) => void;
}

function ViewThread({ threadId, title, campChatId, onOpenChat }: ViewThreadProps) {
  const openThread = useOpenThread(campChatId, onOpenChat);
  return (
    <button
      type="button"
      className="sc-link sc-report-view"
      aria-label={`View thread: ${title}`}
      onClick={() => openThread(threadId)}
    >
      View thread
    </button>
  );
}

interface ReportBlockProps {
  from: { id: string | null; title: string };
  report: ThreadReport;
  currentStatus?: ThreadStatus | null | 'loading';
  suggestions?: readonly ThreadSuggestion[] | undefined;
  campChatId?: string | null | undefined;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

function SuggestionsPart({
  report,
  suggestions,
  campChatId,
  onOpenChat,
}: Omit<ReportBlockProps, 'from' | 'currentStatus'>) {
  const rows = suggestions ?? [];
  if (rows.length === 0 && report.suggested.length === 0) return null;
  return (
    <>
      <dt>{SUGGESTED_THREADS}</dt>
      <dd>
        {rows.length > 0 ? (
          <SuggestedThreads
            suggestions={rows}
            campChatId={campChatId ?? null}
            onOpenChat={onOpenChat}
          />
        ) : (
          <ReviewMarkdown
            text={report.suggested.map((item) => `- ${item.title}: ${item.line}`).join('\n')}
          />
        )}
      </dd>
    </>
  );
}

export function ReportBlock({
  from,
  report,
  currentStatus,
  suggestions,
  campChatId,
  onOpenChat,
}: ReportBlockProps) {
  const title = shownChatTitle(from.title);
  const fromId = from.id;
  const pull = report.pullRequest;
  const bodyId = usePaneId(useId());
  const [chosen, setChosen] = useState<boolean | null>(null);
  const waiting = Boolean(campChatId) && (suggestions ?? []).some((item) => !item.startedAt);
  const [settled, setSettled] = useState(currentStatus ?? null);
  if (settled === 'loading' && currentStatus !== 'loading') setSettled(currentStatus ?? null);
  const status =
    currentStatus && currentStatus !== 'loading' ? currentStatus : reportStatus(report);
  const openStatus = settled === 'loading' ? null : (settled ?? reportStatus(report));
  const open = chosen ?? (openStatus === 'needs_you' || waiting);
  return (
    <section className="sc-card sc-report" data-open={open} aria-label={`Report from ${title}`}>
      <header className="sc-card-h">
        <h3>
          <button
            type="button"
            className="sc-report-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setChosen(!open)}
          >
            <ChevronIcon />
            Report
          </button>
          {' · '}
          {title}
        </h3>
        <ThreadStatusWord status={status} />
        {pull && (
          <a className="sc-report-pr" href={pull.url} target="_blank" rel="noreferrer">
            PR #{pull.number}
          </a>
        )}
        {fromId && onOpenChat && (
          <ViewThread
            threadId={fromId}
            title={title}
            campChatId={campChatId ?? null}
            onOpenChat={onOpenChat}
          />
        )}
        <p className="sc-report-meta">
          {report.check && <span>{checkVerdictLine(report.check)}</span>}
          <span>{REPORT_FOR}</span>
        </p>
      </header>
      <div id={bodyId} hidden={!open}>
        <dl className="sc-report-b">
          {report.reason && <Section label="What happened" text={report.reason} />}
          <Section label="Changed" text={report.changed} />
          {report.proof?.trim() && <Section label="Proof" text={report.proof} />}
          <CheckPart check={report.check} />
          <dt>Branch and pull request</dt>
          <dd>
            <BranchRecord report={report} />
          </dd>
          <Section label="Risks" text={report.risks} />
          <Section label="Blockers" text={report.blockers} />
          <SuggestionsPart
            report={report}
            suggestions={suggestions}
            campChatId={campChatId}
            onOpenChat={onOpenChat}
          />
          {report.said.trim() && <Section label={ALSO_SAID} text={report.said} />}
        </dl>
        <p className="sc-card-f">{checkedFooter(report.check, REPORT_FOOTER)}</p>
      </div>
    </section>
  );
}
