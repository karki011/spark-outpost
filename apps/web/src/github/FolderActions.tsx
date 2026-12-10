import { createContext, useContext, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { useLocateFolder } from '../projects/use-locate-folder.tsx';
import { githubKeys } from './github-api.ts';

export interface FolderActions {
  canLocate: boolean;
  canClone: boolean;
  locate: (item: GithubInboxItem, projectId: string) => void;
  cloneAndLink: (cloneUrl: string) => void;
}

const NO_ACTIONS: FolderActions = {
  canLocate: false,
  canClone: false,
  locate: () => undefined,
  cloneAndLink: () => undefined,
};

const FolderActionsContext = createContext<FolderActions>(NO_ACTIONS);

export const useFolderActions = () => useContext(FolderActionsContext);

function focusRow(pullId: string): void {
  document.querySelector<HTMLElement>(`.gh-main[data-id="${CSS.escape(pullId)}"]`)?.focus();
}

export function FolderActionsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: githubKeys.inbox });
  const locator = useLocateFolder((_project, pullId, current) => {
    if (!pullId || !current()) return void refresh();
    void refresh().then(() => {
      if (current()) focusRow(pullId);
    });
  });
  const adder = useAddFolder({ onAdded: () => void refresh() });
  const { allowed: canLocate, locate } = locator;
  const { allowed: canClone, cloneRepo } = adder;
  const actions: FolderActions = {
    canLocate,
    canClone,
    locate: (item, projectId) => locate(projectId, item.id),
    cloneAndLink: (cloneUrl) => cloneRepo(cloneUrl),
  };
  return (
    <FolderActionsContext.Provider value={actions}>
      {children}
      {locator.flow}
      {adder.flow}
    </FolderActionsContext.Provider>
  );
}
