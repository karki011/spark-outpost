import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GithubRepoPins } from '@spark-outpost/contracts';
import { githubApi, githubKeys } from './github-api.ts';
import { movePin, togglePin } from './repo-pins.ts';

const SCOPE = { id: 'github-repo-pins' };
const NO_PINS: readonly string[] = [];

interface PinSave {
  repos: string[];
  previous: GithubRepoPins | undefined;
}

export interface RepoPinNote {
  repo: string;
  text: string;
}

export interface RepoPins {
  pins: readonly string[];
  note: RepoPinNote | null;
  clearNote: () => void;
  toggle: (repo: string) => void;
  move: (repo: string, step: -1 | 1) => void;
}

export function useRepoPins(): RepoPins {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: githubKeys.repoPins, queryFn: githubApi.repoPins });
  const [note, setNote] = useState<RepoPinNote | null>(null);
  const pins = query.data?.repos ?? NO_PINS;

  const save = useMutation<GithubRepoPins, Error, PinSave>({
    mutationKey: githubKeys.repoPins,
    scope: SCOPE,
    mutationFn: ({ repos }) => githubApi.saveRepoPins(repos),
    onError: (error, { repos, previous }) => {
      queryClient.setQueryData(githubKeys.repoPins, previous);
      void queryClient.invalidateQueries({ queryKey: githubKeys.repoPins });
      const repo = repos.find((pin) => !previous?.repos.includes(pin)) ?? repos[0];
      if (repo) setNote({ repo, text: error.message });
    },
    onSuccess: (saved) => {
      if (queryClient.isMutating({ mutationKey: githubKeys.repoPins }) > 1) return;
      queryClient.setQueryData(githubKeys.repoPins, saved);
    },
  });

  const apply = (change: (current: readonly string[]) => string[] | null) => {
    const previous = queryClient.getQueryData<GithubRepoPins>(githubKeys.repoPins);
    if (!previous) return;
    const repos = change(previous.repos);
    if (!repos) return;
    setNote(null);
    void queryClient.cancelQueries({ queryKey: githubKeys.repoPins });
    queryClient.setQueryData<GithubRepoPins>(githubKeys.repoPins, { repos });
    save.mutate({ repos, previous });
  };

  const toggle = (repo: string) =>
    apply((current) => {
      const change = togglePin(current, repo);
      if ('pins' in change) return change.pins;
      setNote({ repo, text: change.refused });
      return null;
    });

  const move = (repo: string, step: -1 | 1) => apply((current) => movePin(current, repo, step));

  return { pins, note, clearNote: () => setNote(null), toggle, move };
}
