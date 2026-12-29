import { PULL_REQUEST_AUTOMATION, PullRequestMode } from './PullRequestMode.tsx';
import '../spark/spark.css';
import type { Profile } from '@spark-outpost/contracts';
import { PULL_REQUEST_ROWS, PullRequestSettings } from './PullRequestSettings.tsx';
import { hostWords } from '../desktop/host-words.ts';

export const GITHUB_ROWS: readonly string[] = [PULL_REQUEST_AUTOMATION, ...PULL_REQUEST_ROWS];

export function GithubSection({ profile }: { profile: Profile }) {
  return (
    <>
      <PullRequestMode profile={profile} />
      <p className="set-hint">Reviews are set on your {hostWords().computer}.</p>
      <section className="spark-group" aria-labelledby="github-own-pulls">
        <h4 id="github-own-pulls">Your pull requests</h4>
        <PullRequestSettings profile={profile} />
      </section>
    </>
  );
}
