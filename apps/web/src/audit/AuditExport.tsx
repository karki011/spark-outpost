import { useQuery } from '@tanstack/react-query';
import type { AuditSummary } from '@spark-outpost/contracts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createAuditApi } from './audit-api.ts';
import { ExportButton } from '../ui/ExportButton.tsx';

const PREVIEW_LINES = 6;

async function csvPreview(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The server responded with ${response.status}.`);
  const lines = (await response.text()).trimEnd().split(/\r?\n/);
  const shown = lines.slice(0, PREVIEW_LINES);
  return lines.length > PREVIEW_LINES ? `${shown.join('\n')}\n…` : shown.join('\n');
}

export function AuditExport({
  conversationId,
  summary,
}: {
  conversationId: string;
  summary: AuditSummary;
}) {
  const auditApi = usePlaceApi(createAuditApi);
  const csvUrl = auditApi.exportUrl(conversationId, 'csv');
  const jsonlUrl = auditApi.exportUrl(conversationId, 'jsonl');
  const preview = useQuery({
    queryKey: ['audit', conversationId, 'csv-preview', summary.totals.runs],
    queryFn: () => csvPreview(csvUrl),
  });
  const messages = summary.runs.reduce((total, run) => total + run.logEntries, 0);
  return (
    <>
      <p className="lede">
        Take this chat with you. The export has every step with a checksum, so anyone can verify the
        record. Secrets are redacted before anything is stored.
      </p>
      <div className="xrow">
        <div className="xcard">
          <b>Messages as JSONL</b>
          <p>
            {summary.runs.length} {summary.runs.length === 1 ? 'run' : 'runs'} and {messages}{' '}
            protocol {messages === 1 ? 'message' : 'messages'}, one per line.
          </p>
          <ExportButton
            url={jsonlUrl}
            fileName={`conversation-${conversationId}-audit.jsonl`}
            label="Download .jsonl"
            primary
          />
        </div>
        <div className="xcard">
          <b>Cost as CSV</b>
          <p>Tokens, cost, and cost source per run, for spreadsheets.</p>
          <ExportButton
            url={csvUrl}
            fileName={`conversation-${conversationId}-cost.csv`}
            label="Download .csv"
          />
        </div>
      </div>
      <h4 className="ah">Preview · cost.csv</h4>
      {preview.data === undefined ? (
        <QueryWait query={preview} what="the preview">
          <Skeleton label="Preparing the preview" shape="diff" rows={PREVIEW_LINES} />
        </QueryWait>
      ) : (
        <pre className="xprev" tabIndex={0} aria-label="CSV preview">
          {preview.data}
        </pre>
      )}
    </>
  );
}
