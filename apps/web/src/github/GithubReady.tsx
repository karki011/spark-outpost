import type { GithubInboxItem } from '@spark-outpost/contracts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { fullDate, updatedLabel } from './github-model.ts';
import { People } from './People.tsx';
import { LEAVES_NOTE, readyChecklist, shortSha } from './ready-model.ts';

interface ReadyBlockProps {
  item: GithubInboxItem;
  now: number;
}

const TITLE = {
  ready: 'Why it is ready',
  almost: 'What it waits on',
  waiting: 'Not ready yet',
};

export function ReadyBlock({ item, now }: ReadyBlockProps) {
  const ready = item.ready;
  if (!ready) return null;
  return (
    <section className="gh-why" aria-label={TITLE[ready.state]}>
      <h4>{TITLE[ready.state]}</h4>
      <ul className="gh-why-list">
        {readyChecklist(item).map((line) => (
          <li key={line.key} className={line.ok ? 'ok' : 'waits'}>
            <Glyph name={line.ok ? 'check' : 'clock'} size={15} />
            <span className="sr-only">{line.ok ? 'Done: ' : 'Waiting: '}</span>
            <span className="gh-why-label">{line.label}</span>
            {line.note && <span className="gh-why-note">{line.note}</span>}
            {line.key === 'review' && line.ok && (
              <People item={item} logins={item.approvedBy} role="Approved by" size={18} />
            )}
          </li>
        ))}
      </ul>
      {ready.checkedHeadSha && (
        <>
          <h4>Checked</h4>
          <p className="gh-why-commit">
            <span>
              Commit <code>{shortSha(ready.checkedHeadSha)}</code>
              {item.headRef && (
                <>
                  {' '}
                  on <code>{item.headRef}</code>
                </>
              )}
            </span>
            {ready.checkedAt && (
              <time dateTime={ready.checkedAt} title={fullDate(ready.checkedAt)}>
                {updatedLabel(ready.checkedAt, now).replace('updated ', '')}
              </time>
            )}
          </p>
        </>
      )}
      {ready.state === 'ready' && (
        <p className="gh-why-leaves">
          <Glyph name="info" size={14} />
          <span>{LEAVES_NOTE}</span>
        </p>
      )}
    </section>
  );
}
