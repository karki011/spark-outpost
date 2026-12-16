import './review-settings.css';
import { useId } from 'react';
import type { GithubReviewSettings } from '@spark-outpost/contracts';
import { SettingRow } from '../settings/SettingRow.tsx';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import { WarnIcon, WorkflowIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { Switch } from '../ui/Switch.tsx';
import { AddStarterReviewer } from './AddStarterReviewer.tsx';
import { ReviewRepos } from './ReviewRepos.tsx';
import {
  NEEDS_REVIEWER,
  NO_REVIEWER_KEY,
  reviewerKey,
  withCurrentReviewer,
  type ReviewerGroups,
  type ReviewerOption,
  type SettingsChange,
} from './review-settings-model.ts';
import { useReviewerGroups, useReviewSettings } from './use-review-settings.ts';

export const REVIEW_AUTOMATICALLY = 'Review automatically';
export const REVIEW_WITH = 'Review with';
export const REPOSITORIES = 'Repositories';
export const REVIEW_SETTING_ROWS = [REVIEW_AUTOMATICALLY, REVIEW_WITH, REPOSITORIES];

interface ReviewSettingsProps {
  onOpenSparks?: (() => void) | undefined;
}

function choiceOf(option: ReviewerOption): PickerChoice {
  const kind = option.kind === 'workflow' ? 'Workflow' : 'Spark';
  const face = option.faces?.[0];
  return {
    id: reviewerKey(option),
    label: option.name,
    description: option.detail ? `${kind} · ${option.detail}` : kind,
    icon: face ? <TeammateFace face={face} size={18} /> : <WorkflowIcon />,
  };
}

interface RowProps extends ReviewSettingsProps {
  settings: GithubReviewSettings;
  onChange: (change: SettingsChange) => void;
}

function AutomaticRow({ settings, onChange }: RowProps) {
  const hintId = useId();
  const blocked = settings.reviewer === null;
  return (
    <SettingRow
      label={REVIEW_AUTOMATICALLY}
      hint={
        blocked
          ? NEEDS_REVIEWER
          : settings.autoReview
            ? 'Review requests and new commits trigger a review in enabled repositories. Drafts wait.'
            : 'Choose Review now to start a review. Your repository choices stay saved.'
      }
      hintId={hintId}
      disabled={blocked}
    >
      <Switch
        label={REVIEW_AUTOMATICALLY}
        checked={settings.autoReview}
        disabled={blocked}
        describedBy={hintId}
        onChange={(autoReview) => onChange({ autoReview })}
      />
    </SettingRow>
  );
}

interface ReviewWithRowProps extends RowProps {
  groups: ReviewerGroups;
  loading: boolean;
}

function ReviewWithRow({ settings, groups, loading, onChange, onOpenSparks }: ReviewWithRowProps) {
  const hintId = useId();
  const shown = withCurrentReviewer(groups, settings);
  const options = [...shown.sparks, ...shown.workflows];
  const pick = (id: string) =>
    onChange({ reviewer: options.find((option) => reviewerKey(option) === id) ?? null });
  return (
    <SettingRow
      label={REVIEW_WITH}
      hint="The reviewer’s instructions decide whether to comment, approve or keep results in Spark."
      hintId={hintId}
    >
      <div className="rv-wide rv-with">
        <ChoicePicker
          label={REVIEW_WITH}
          describedBy={hintId}
          placeholder="Choose a Spark or workflow"
          disabled={loading}
          value={reviewerKey(settings.reviewer)}
          choices={[{ id: NO_REVIEWER_KEY, label: 'None' }, ...options.map(choiceOf)]}
          onChange={pick}
        />
        {!loading && options.length === 0 && (
          <div className="rv-none">
            <p>
              Reviews need a Spark or a workflow that reviews with its own instructions. Add Pip, a
              starter code reviewer you can edit, or make your own on the Sparks page.
            </p>
            <AddStarterReviewer onPicked={(reviewer) => onChange({ reviewer })} />
            {onOpenSparks && (
              <button type="button" className="btn line sm" onClick={onOpenSparks}>
                Open Sparks
              </button>
            )}
          </div>
        )}
      </div>
    </SettingRow>
  );
}

function RepositoriesRow({ settings, onChange }: RowProps) {
  const hintId = useId();
  return (
    <SettingRow
      label={REPOSITORIES}
      hint="Switches control automatic reviews. All pull requests stay visible."
      hintId={hintId}
    >
      <ReviewRepos settings={settings} describedBy={hintId} onChange={onChange} />
    </SettingRow>
  );
}

export function ReviewSettings({ onOpenSparks }: ReviewSettingsProps) {
  const { query, settings, saveError, change } = useReviewSettings();
  const reviewers = useReviewerGroups();
  if (!settings) {
    return (
      <QueryWait query={query} what="the review settings">
        <Skeleton label="Loading review settings" shape="lines" rows={4} />
      </QueryWait>
    );
  }
  return (
    <div className="rv-set">
      {saveError && (
        <p className="rv-error" role="alert">
          <WarnIcon />
          <span>Couldn’t save: {saveError}</span>
        </p>
      )}
      <AutomaticRow settings={settings} onChange={change} />
      <ReviewWithRow
        settings={settings}
        groups={reviewers.groups}
        loading={reviewers.loading}
        onChange={change}
        onOpenSparks={onOpenSparks}
      />
      <RepositoriesRow settings={settings} onChange={change} />
    </div>
  );
}
