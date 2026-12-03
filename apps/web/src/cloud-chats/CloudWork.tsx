import {
  SPARK_RUN_STATUS_WORDS,
  type CloudChatPage,
  type HostedPublishResult,
  type HostedRunView,
} from '@spark-outpost/contracts';
import { outsideTarget } from '../browser/outside-link.ts';
import { CloudIcon, ExternalLinkIcon } from '../ui/icons.tsx';

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function starter(page: CloudChatPage): string {
  if (!page.view) return 'You';
  if (page.view.startedByYou) return 'You';
  return page.view.owner ?? 'Someone else';
}

function lastPublish(view: HostedRunView | null): HostedPublishResult | null {
  const entries = view?.entries ?? [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind === 'publish') return entry.result;
  }
  return null;
}

function PublishFacts({ result }: { result: HostedPublishResult }) {
  return (
    <>
      {result.branch && (
        <>
          <dt>Branch</dt>
          <dd className="cloud-mono">{result.branch}</dd>
        </>
      )}
      {result.pull && (
        <>
          <dt>Pull request</dt>
          <dd>
            <a href={result.pull.url} target={outsideTarget()} rel="noreferrer">
              #{result.pull.number}
            </a>
          </dd>
        </>
      )}
      <dt>Publish</dt>
      <dd>{result.line}</dd>
    </>
  );
}

export function CloudWork({ page, labelId }: { page: CloudChatPage; labelId: string }) {
  const { chat, view } = page;
  const status = view?.status ?? chat.status;
  const published = lastPublish(view);
  return (
    <aside className="cloud-work" aria-labelledby={labelId}>
      <h2 id={labelId} className="cloud-work-title">
        Work
      </h2>
      <dl className="cloud-facts">
        <dt>Runs on</dt>
        <dd className="cloud-tag-text">
          <CloudIcon />
          Cloud · {chat.sparkName}
        </dd>
        <dt>Started</dt>
        <dd>
          {starter(page)} · {timeOf(chat.createdAt)}
        </dd>
        {status && (
          <>
            <dt>Status</dt>
            <dd>{SPARK_RUN_STATUS_WORDS[status]}</dd>
          </>
        )}
        {published && <PublishFacts result={published} />}
      </dl>
      <p className="cloud-work-note">
        This chat keeps running if you close the lid. Follow it from your phone at{' '}
        {chat.sparkOrigin.replace(/^https?:\/\//, '')}.
      </p>
      <a className="btn line sm" href={chat.sparkOrigin} target={outsideTarget()} rel="noreferrer">
        Open in browser
        <ExternalLinkIcon />
      </a>
    </aside>
  );
}
