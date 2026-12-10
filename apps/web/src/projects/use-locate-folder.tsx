import { useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@spark-outpost/contracts';
import { projectKeys, projectsApi } from '../api/projects.ts';
import { FolderDialog } from '../chat/project/FolderDialog.tsx';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { defaultFolderPath } from './add-folder.ts';

interface Target {
  projectId: string;
  startPath: string | null;
  opener: HTMLElement | null;
}

export interface LocateFolder {
  allowed: boolean;
  locate: (projectId: string) => void;
  flow: ReactNode;
}

function focusBack(opener: HTMLElement | null): void {
  if (opener?.isConnected) opener.focus();
}

export function useLocateFolder(onLocated: (project: Project) => void): LocateFolder {
  const queryClient = useQueryClient();
  const allowed = useRemoteClient().allows('projects');
  const [target, setTarget] = useState<Target | null>(null);
  const move = useMutation({
    mutationFn: ({ projectId, rootPath }: { projectId: string; rootPath: string }) =>
      projectsApi.locate(projectId, rootPath),
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: projectKeys.all });
      focusBack(target?.opener ?? null);
      setTarget(null);
      onLocated(project);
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
          linking={move.isPending}
          error={move.isError ? move.error.message : null}
          onUse={(rootPath) => move.mutate({ projectId: target.projectId, rootPath })}
          onClose={close}
        />
      )}
    </AnimatePresence>
  );

  return {
    allowed,
    locate: (projectId) => {
      if (!allowed) return;
      move.reset();
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const projects = queryClient.getQueryData<Project[]>(projectKeys.all) ?? [];
      setTarget({ projectId, startPath: defaultFolderPath(projects), opener });
    },
    flow,
  };
}
