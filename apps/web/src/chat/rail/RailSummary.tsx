import type { ReactNode } from 'react';
import { BookIcon, FolderIcon, ShieldIcon } from '../../ui/icons.tsx';
import { WhoIcon } from '../../tasks/TaskIcons.tsx';
import { Counts } from '../changes/FileChangeList.tsx';
import { ChangesIcon, PullRequestIcon, UsageIcon } from './RailIcons.tsx';
import type { RailAction, RailRow, RailRowId } from './rail-model.ts';

interface RailSummaryProps {
  rows: readonly RailRow[];
  provider: string;
  onAction(action: RailAction): void;
}

function rowIcon(id: RailRowId, provider: string): ReactNode {
  if (id === 'project') return <FolderIcon />;
  if (id === 'agent') return <WhoIcon provider={provider} />;
  if (id === 'following') return <BookIcon />;
  if (id === 'autonomy') return <ShieldIcon />;
  if (id === 'changes') return <ChangesIcon />;
  if (id === 'pr') return <PullRequestIcon />;
  return <UsageIcon />;
}

function RowBody({ row, provider }: { row: RailRow; provider: string }) {
  return (
    <>
      <span className="crail-ico" aria-hidden="true">
        {rowIcon(row.id, provider)}
      </span>
      <span className="crail-main">{row.text}</span>
      {row.counts ? (
        <span className="crail-detail">
          <Counts added={row.counts.added} removed={row.counts.removed} />
        </span>
      ) : (
        row.detail && <span className="crail-detail">{row.detail}</span>
      )}
    </>
  );
}

export function RailSummary({ rows, provider, onAction }: RailSummaryProps) {
  return (
    <ul className="crail-rows" aria-label="This chat">
      {rows.map((row) => {
        const className = row.tone ? `crail-row ${row.tone}` : 'crail-row';
        const body = <RowBody row={row} provider={provider} />;
        const { action } = row;
        return (
          <li key={row.id} data-row={row.id}>
            {action?.kind === 'link' && (
              <a
                className={className}
                href={action.href}
                target="_blank"
                rel="noreferrer"
                aria-label={row.label}
                title={row.label}
              >
                {body}
              </a>
            )}
            {action && action.kind !== 'link' && (
              <button
                type="button"
                className={className}
                aria-label={row.label}
                title={row.label}
                onClick={() => onAction(action)}
              >
                {body}
              </button>
            )}
            {row.repos && (
              <ul className="crail-repos" aria-label="Changes by repo">
                {row.repos.map((repo) => (
                  <li key={repo.id}>
                    <button
                      type="button"
                      className="crail-row crail-repo"
                      aria-label={repo.label}
                      title={repo.label}
                      onClick={() => onAction({ kind: 'changes', repo: repo.id })}
                    >
                      <span className="crail-main">{repo.name}</span>
                      <span className="crail-detail">
                        <Counts added={repo.added} removed={repo.removed} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!action && (
              <div className={className} title={row.label}>
                <span className="sr-only">{row.label}</span>
                <span className="crail-line" aria-hidden="true">
                  {body}
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
