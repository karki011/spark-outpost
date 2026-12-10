import type { GithubInboxItem } from '@spark-outpost/contracts';
import { UserAvatar } from '../brand/UserAvatar.tsx';
import { personAvatarSrc } from './github-model.ts';

const SHOWN = 4;

interface PersonProps {
  item: Pick<GithubInboxItem, 'url'>;
  login: string;
  label: string;
  size?: number;
}

export function PersonAvatar({ item, login, label, size = 20 }: PersonProps) {
  return (
    <span className="gh-pr-avatar" role="img" aria-label={label} title={label}>
      <UserAvatar displayName={login} size={size} src={personAvatarSrc(item.url, login)} />
    </span>
  );
}

interface PeopleProps {
  item: Pick<GithubInboxItem, 'url'>;
  logins: readonly string[];
  role: string;
  empty?: string;
  size?: number;
}

export function People({ item, logins, role, empty, size = 20 }: PeopleProps) {
  if (logins.length === 0) return empty ? <>{empty}</> : null;
  const label = `${role} ${logins.join(', ')}`;
  const rest = logins.length - SHOWN;
  return (
    <span className="gh-people" role="img" aria-label={label} title={label}>
      {logins.slice(0, SHOWN).map((login) => (
        <span key={login} className="gh-people-one" title={`${role} ${login}`}>
          <UserAvatar displayName={login} size={size} src={personAvatarSrc(item.url, login)} />
        </span>
      ))}
      {rest > 0 && <span className="gh-people-more">+{rest}</span>}
    </span>
  );
}
