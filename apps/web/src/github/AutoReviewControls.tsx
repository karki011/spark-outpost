import './auto-review.css';
import { useId, useState } from 'react';
import type { GithubReviewSettings } from '@spark-outpost/contracts';
import { SettingRow } from '../settings/SettingRow.tsx';
import { WarnIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import {
  levelsBlocked,
  reviewerKey,
  withCurrentReviewer,
  type ReviewerGroups,
  type ReviewerOption,
} from './auto-review-model.ts';
import { AddStarterReviewer } from './AddStarterReviewer.tsx';
import { REPOSITORIES, RepoLevels } from './RepoLevels.tsx';
import { useRepoLevelRows } from './use-repo-level-rows.ts';
import { ReviewerList } from './ReviewerList.tsx';
import { useReviewerGroups, useReviewSettings } from './use-review-settings.ts';

export const REVIEW_WITH = 'Review with';
export const AUTO_REVIEW_ROWS = [REVIEW_WITH, REPOSITORIES];

interface AutoReviewControlsProps {
  onOpenSparks?: (() => void) | undefined;
}

function NoReviewers({ onOpenSparks, onPicked }: NoReviewersProps) {
  return (
    <div className="ar-none">
      <p>
        Auto-review needs a reviewer: a Spark or a workflow that reviews with its own instructions.
        Add Pip, a starter code reviewer you can edit, or make your own on the Sparks page.
      </p>
      <span className="ar-none-acts">
        <AddStarterReviewer onPicked={onPicked} />
        {onOpenSparks && (
          <button type="button" className="btn line sm" onClick={onOpenSparks}>
            Open Sparks
          </button>
        )}
      </span>
    </div>
  );
}

interface NoReviewersProps extends AutoReviewControlsProps {
  onPicked: (reviewer: ReviewerOption) => void;
}

interface ReviewWithRowProps extends AutoReviewControlsProps {
  settings: GithubReviewSettings;
  groups: ReviewerGroups;
  loading: boolean;
  onPick: Parameters<typeof ReviewerList>[0]['onPick'];
}

function ReviewWithRow({ settings, groups, loading, onPick, onOpenSparks }: ReviewWithRowProps) {
  const hintId = useId();
  const [added, setAdded] = useState(false);
  const shown = withCurrentReviewer(groups, settings);
  const empty = !loading && shown.sparks.length === 0 && shown.workflows.length === 0;
  return (
    <SettingRow
      label={REVIEW_WITH}
      hint="One Spark or one workflow. It reviews with its own instructions."
      hintId={hintId}
    >
      {empty ? (
        <NoReviewers
          onOpenSparks={onOpenSparks}
          onPicked={(reviewer) => {
            setAdded(true);
            onPick(reviewer);
          }}
        />
      ) : (
        <ReviewerList
          groups={shown}
          value={reviewerKey(settings.reviewer)}
          describedBy={hintId}
          focusOnMount={added}
          onPick={onPick}
        />
      )}
    </SettingRow>
  );
}

export function AutoReviewControls({ onOpenSparks }: AutoReviewControlsProps) {
  const { query, settings, saveError, change } = useReviewSettings();
  const reviewers = useReviewerGroups();
  const rows = useRepoLevelRows(settings);
  if (!settings) {
    return (
      <QueryWait query={query} what="auto-review">
        <Skeleton label="Loading auto-review" shape="lines" rows={4} />
      </QueryWait>
    );
  }
  const blocked = levelsBlocked(settings);
  return (
    <div className="ar-controls">
      {saveError && (
        <p className="ar-error" role="alert">
          <WarnIcon />
          <span>Couldn’t save: {saveError}</span>
        </p>
      )}
      <ReviewWithRow
        settings={settings}
        groups={reviewers.groups}
        loading={reviewers.loading}
        onPick={(reviewer) => change({ reviewer })}
        onOpenSparks={onOpenSparks}
      />
      {blocked ? (
        <p className="ar-blocked">{blocked}</p>
      ) : (
        <RepoLevels
          settings={settings}
          rows={rows}
          onLevel={(repo, level) => change({ repo, level })}
          onDefault={(defaultLevel) => change({ defaultLevel })}
        />
      )}
    </div>
  );
}
