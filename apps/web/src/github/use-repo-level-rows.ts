import { useMemo } from 'react';
import type { GithubReviewSettings } from '@spark-outpost/contracts';
import { repoLevelRows, type RepoLevelRow } from './auto-review-model.ts';
import { useGithubInboxQuery } from './use-github-inbox.ts';
import { useRepoPins } from './use-repo-pins.ts';

const NONE: RepoLevelRow[] = [];

export function useRepoLevelRows(settings: GithubReviewSettings | undefined): RepoLevelRow[] {
  const inbox = useGithubInboxQuery();
  const { pins } = useRepoPins();
  const data = inbox.data;
  return useMemo(() => {
    if (!settings) return NONE;
    const linked = data?.repos ?? [];
    const known = [...(data?.items ?? []).map((item) => item.repo), ...linked, ...pins];
    return repoLevelRows(settings, known, linked);
  }, [settings, data, pins]);
}
