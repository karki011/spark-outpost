const PULL_REQUEST =
  /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})\/pull\/(\d{1,9})(?![\d])/g;

export interface PullRequestLink {
  url: string;
  title: string;
}

export const PULL_REQUEST_URL_MAX = 256;

export function findPullRequests(text: string, endingBy = text.length): PullRequestLink[] {
  const found = new Map<string, PullRequestLink>();
  for (const match of text.matchAll(PULL_REQUEST)) {
    if (match.index + match[0].length > endingBy) continue;
    const [, owner, repo, number] = match;
    const url = `https://github.com/${owner}/${repo}/pull/${Number(number)}`;
    if (!found.has(url)) found.set(url, { url, title: `${owner}/${repo}#${Number(number)}` });
  }
  return [...found.values()];
}
