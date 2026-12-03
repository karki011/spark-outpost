const EMAIL = /^[^\s<>@,;"\\]{1,64}@[A-Za-z0-9.-]{1,253}$/;
const NAME_MAX = 100;

export const SPARK_COMMITTER = { name: 'Spark Outpost', email: 'spark@spark-outpost.invalid' };

export interface CommitAuthor {
  name: string;
  email: string;
}

function cleanName(name: string): string {
  const plain = [...name]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127 && !'<>'.includes(char);
    })
    .join('')
    .trim();
  return plain.slice(0, NAME_MAX).trim();
}

export function authorOf(name: string | null, email: string | null): CommitAuthor | null {
  if (!email || !EMAIL.test(email)) return null;
  const named = cleanName(name ?? '') || cleanName(email.split('@')[0] ?? '');
  return named ? { name: named, email } : null;
}

export function identityEnv(author: CommitAuthor): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: SPARK_COMMITTER.name,
    GIT_COMMITTER_EMAIL: SPARK_COMMITTER.email,
  };
}
