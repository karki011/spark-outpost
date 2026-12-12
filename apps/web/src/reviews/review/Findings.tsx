import {
  FINDING_SEVERITIES,
  findingPlace,
  findingsBySeverity,
  type FindingSeverity,
  type GithubReview,
  type ReviewFinding,
  type ReviewFindingCounts,
} from '@spark-outpost/contracts';
import type { PullRow } from '../pull-rows.ts';
import { SeverityIcon } from '../review-icons.tsx';
import { SEVERITY_WORD } from './review-model.ts';
import { SendToChat } from './SendToChat.tsx';

export function SeverityMark({ severity, text }: { severity: FindingSeverity; text?: string }) {
  return (
    <span className="rv-sev" data-sev={severity}>
      <SeverityIcon severity={severity} />
      {text ?? SEVERITY_WORD[severity]}
    </span>
  );
}

export function PathText({ place }: { place: string }) {
  const cut = place.lastIndexOf('/');
  if (cut <= 0) return <span className="rv-path">{place}</span>;
  return (
    <span className="rv-path" title={place}>
      <span className="rv-path-dir">{place.slice(0, cut)}</span>
      <span className="rv-path-file">{place.slice(cut)}</span>
    </span>
  );
}

interface FindingRowProps {
  finding: ReviewFinding;
  showSeverity: boolean;
  share?: { row: PullRow; review: GithubReview; onOpenChat: (id: string) => void } | undefined;
}

function FindingRow({ finding, showSeverity, share }: FindingRowProps) {
  const place = findingPlace(finding);
  return (
    <li className="rv-find" data-plain={showSeverity ? undefined : ''}>
      {showSeverity && <SeverityMark severity={finding.severity} />}
      <div className="rv-find-body">
        {place && <PathText place={place} />}
        <p>{finding.text}</p>
      </div>
      {share && (
        <SendToChat
          row={share.row}
          review={share.review}
          finding={finding}
          onOpenChat={share.onOpenChat}
        />
      )}
    </li>
  );
}

export function FindingCounts({ counts }: { counts: ReviewFindingCounts }) {
  return (
    <p className="rv-counts">
      {FINDING_SEVERITIES.map((severity) => (
        <span key={severity} data-zero={counts[severity] === 0 ? '' : undefined}>
          <SeverityMark severity={severity} text={`${counts[severity]} ${severity}`} />
        </span>
      ))}
    </p>
  );
}

interface FindingsSoFarProps {
  findings: readonly ReviewFinding[];
}

export function FindingsSoFar({ findings }: FindingsSoFarProps) {
  if (findings.length === 0) return null;
  return (
    <section aria-label="Findings so far">
      <h3 className="rv-sech">
        Findings so far <span className="rv-n">{findings.length}</span>
        <span className="rv-sech-more">More may follow</span>
      </h3>
      <ul className="rv-finds">
        {findings.map((finding, index) => (
          <FindingRow key={index} finding={finding} showSeverity />
        ))}
      </ul>
    </section>
  );
}

interface FindingGroupsProps {
  findings: readonly ReviewFinding[];
  row: PullRow;
  review: GithubReview;
  onOpenChat: (conversationId: string) => void;
}

export function FindingGroups({ findings, row, review, onOpenChat }: FindingGroupsProps) {
  return (
    <>
      {findingsBySeverity(findings).map((group) => (
        <section key={group.severity} aria-label={`${SEVERITY_WORD[group.severity]} findings`}>
          <h3 className="rv-sech">
            <SeverityMark severity={group.severity} />
            <span className="rv-n">{group.findings.length}</span>
          </h3>
          <ul className="rv-finds">
            {group.findings.map((finding, index) => (
              <FindingRow
                key={index}
                finding={finding}
                showSeverity={false}
                share={{ row, review, onOpenChat }}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
