import { useRef, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@spark-outpost/contracts';
import { createProjectsApi, projectKeys } from '../api/projects.ts';
import { FolderDialog } from '../chat/project/FolderDialog.tsx';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { defaultFolderPath } from './add-folder.ts';

interface Target {
  attempt: number;
  projectId: string;
  returnTo: string | null;
  startPath: string | null;
  opener: HTMLElement | null;
}

interface Move {
  target: Target;
  rootPath: string;
}

export interface LocateFolder {
  allowed: boolean;
  locate: (projectId: string, returnTo?: string) => void;
  flow: ReactNode;
}

function focusBack(opener: HTMLElement | null): void {
  if (opener?.isConnected) opener.focus();
}

export function useLocateFolder(
  onLocated: (project: Project, returnTo: string | null, current: () => boolean) => void,
): LocateFolder {
  const queryClient = useQueryClient();
  const projectsApi = usePlaceApi(createProjectsApi);
  const allowed = usePaneRemote().allows('projects');
  const [target, setTarget] = useState<Target | null>(null);
  const attempts = useRef(0);
  const move = useMutation({
    mutationFn: ({ target: moved, rootPath }: Move) =>
      projectsApi.locate(moved.projectId, rootPath),
    onSuccess: (project, { target: moved }) => {
      void queryClient.invalidateQueries({ queryKey: projectKeys.all });
      setTarget((current) => (current?.attempt === moved.attempt ? null : current));
      onLocated(project, moved.returnTo, () => attempts.current === moved.attempt);
    },
  });

  const close = () => {
    focusBack(target?.opener ?? null);
    setTarget(null);
  };

  const flow = (
    <AnimatePresence>
      {target && (
        <FolderDialog
          key="locate-folder"
          purpose="locate"
          startPath={target.startPath}
          linking={move.isPending && move.variables.target.attempt === target.attempt}
          error={
            move.isError && move.variables.target.attempt === target.attempt
              ? move.error.message
              : null
          }
          onUse={(rootPath) => move.mutate({ target, rootPath })}
          onClose={close}
        />
      )}
    </AnimatePresence>
  );

  return {
    allowed,
    locate: (projectId, returnTo) => {
      if (!allowed) return;
      attempts.current += 1;
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const projects = queryClient.getQueryData<Project[]>(projectKeys.all) ?? [];
      setTarget({
        attempt: attempts.current,
        projectId,
        returnTo: returnTo ?? null,
        startPath: defaultFolderPath(projects),
        opener,
      });
    },
    flow,
  };
}
