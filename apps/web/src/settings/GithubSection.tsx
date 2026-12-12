import '../spark/spark.css';
import type { Profile } from '@spark-outpost/contracts';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { REVIEW_SETTING_ROWS, ReviewSettings } from '../reviews/ReviewSettings.tsx';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { PULL_REQUEST_ROWS, PullRequestSettings } from './PullRequestSettings.tsx';
import type { SettingsClient } from './settings-sections.tsx';
import { hostWords } from '../desktop/host-words.ts';

export function githubRows({ remote }: SettingsClient): readonly string[] {
  return remote ? PULL_REQUEST_ROWS : [...REVIEW_SETTING_ROWS, ...PULL_REQUEST_ROWS];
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
        <section className="spark-group" aria-labelledby="github-reviews">
          <h4 id="github-reviews">Reviews</h4>
          <ReviewSettings onOpenSparks={onOpenSparks} />
        </section>
      ) : (
        <p className="set-hint">Reviews are set on your {hostWords().computer}.</p>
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
        Whether pull requests you are asked to review are reviewed automatically, who reviews them
        and in which repositories, and what Spark does with the pull requests your chats open. The
        gear on the Reviews page opens the same review settings.
      </p>
      <GithubSettingsBody profile={profile} onOpenSparks={openSparks} />
    </>
  );
}
