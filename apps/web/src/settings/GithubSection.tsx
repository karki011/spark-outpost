import '../spark/spark.css';
import { useId } from 'react';
import type { Profile } from '@spark-outpost/contracts';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { AUTO_REVIEW_ROWS, AutoReviewControls } from '../github/AutoReviewControls.tsx';
import { WINDOW_CHOICES, windowDaysOf } from '../github/github-model.ts';
import { useGithubInbox } from '../github/use-github-inbox.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { Segmented } from '../ui/Segmented.tsx';
import { PULL_REQUEST_ROWS, PullRequestSettings } from './PullRequestSettings.tsx';
import { SettingRow } from './SettingRow.tsx';
import type { SettingsClient } from './settings-sections.tsx';
import { hostWords } from '../desktop/host-words.ts';

const SHOW_FROM = 'Show pull requests from';

export function githubRows({ remote }: SettingsClient): readonly string[] {
  return remote ? PULL_REQUEST_ROWS : [...AUTO_REVIEW_ROWS, SHOW_FROM, ...PULL_REQUEST_ROWS];
}

function InboxWindowSetting() {
  const hintId = useId();
  const { inbox, windowDays } = useGithubInbox();
  const value = windowDays.isPending ? windowDays.variables : (inbox.data?.windowDays ?? 14);
  const hint = windowDays.isError
    ? `Couldn’t save: ${windowDays.error.message}`
    : 'Counted from the last update on each pull request.';
  return (
    <SettingRow label={SHOW_FROM} hint={hint} hintId={hintId}>
      <Segmented
        ariaLabel={SHOW_FROM}
        describedBy={hintId}
        options={WINDOW_CHOICES}
        value={String(value)}
        onChange={(id) => windowDays.mutate(windowDaysOf(id))}
      />
    </SettingRow>
  );
}

function MacOnlyGroups({ onOpenSparks }: { onOpenSparks?: (() => void) | undefined }) {
  return (
    <>
      <section className="spark-group" aria-labelledby="github-auto-review">
        <h4 id="github-auto-review">Auto-review</h4>
        <AutoReviewControls onOpenSparks={onOpenSparks} />
      </section>
      <section className="spark-group" aria-labelledby="github-page-rows">
        <h4 id="github-page-rows">This page</h4>
        <InboxWindowSetting />
      </section>
    </>
  );
}

interface GithubSettingsBodyProps {
  profile: Profile;
  onOpenSparks?: (() => void) | undefined;
}

export function GithubSettingsBody({ profile, onOpenSparks }: GithubSettingsBodyProps) {
  const { remote, session } = useRemoteClient();
  const onMac = session !== undefined && !remote;
  return (
    <>
      {onMac ? (
        <MacOnlyGroups onOpenSparks={onOpenSparks} />
      ) : (
        <p className="set-hint">
          The GitHub page and auto-review are set on your {hostWords().computer}.
        </p>
      )}
      <section className="spark-group" aria-labelledby="github-own-pulls">
        <h4 id="github-own-pulls">Your pull requests</h4>
        <PullRequestSettings profile={profile} />
      </section>
    </>
  );
}

export function GithubSection({ profile }: { profile: Profile }) {
  const openSparks = sparkDesktop()?.settingsWindow ? undefined : () => openSparksPage();
  return (
    <>
      <p className="lede">
        Who reviews pull requests you are asked to review and in which repositories, what the GitHub
        page shows, and what Spark does with the pull requests your chats open. The gear on the
        GitHub page opens the same settings.
      </p>
      <GithubSettingsBody profile={profile} onOpenSparks={openSparks} />
    </>
  );
}
