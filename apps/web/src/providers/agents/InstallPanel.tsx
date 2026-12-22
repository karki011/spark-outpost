import type { ReactNode, Ref } from 'react';
import type { AgentInstall, AgentInstallPreview } from '@spark-outpost/contracts';
import { InstallConfirm } from './InstallConfirm.tsx';
import { InstallProgress } from './InstallProgress.tsx';
import type { InstallView } from './install-view.ts';
import { spokenInstall } from './install-words.ts';
import { installError, type InstallActions } from './use-agent-installs.ts';

interface InstallPanelProps {
  ref: Ref<HTMLDivElement>;
  view: InstallView;
  registryId: string;
  name: string;
  current?: string | undefined;
  install: AgentInstall | null;
  actions: InstallActions;
  onConfirm: (preview: AgentInstallPreview) => void;
  onConfirming: (open: boolean) => void;
  onRetry: (install: AgentInstall) => void;
  children?: ReactNode;
}

export function InstallPanel({
  ref,
  view,
  registryId,
  name,
  current,
  install,
  actions,
  onConfirm,
  onConfirming,
  onRetry,
  children,
}: InstallPanelProps) {
  return (
    <div
      ref={ref}
      className="agent-panel"
      role="group"
      aria-label={current ? `${name} version change` : `Install ${name}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || view !== 'confirm') return;
        event.preventDefault();
        onConfirming(false);
      }}
    >
      <span className="sr-only" role="status">
        {install && view !== 'confirm' && spokenInstall(install)}
      </span>
      {view === 'confirm' && (
        <InstallConfirm
          registryId={registryId}
          name={name}
          current={current}
          starting={actions.start.isPending}
          startError={actions.start.error}
          onConfirm={onConfirm}
          onCancel={() => onConfirming(false)}
        />
      )}
      {install && (view === 'progress' || view === 'failed') && (
        <InstallProgress
          install={install}
          current={current}
          busy={actions.cancel.isPending || actions.dismiss.isPending || actions.start.isPending}
          error={installError(actions.start.error ?? actions.cancel.error ?? actions.dismiss.error)}
          onCancel={() => actions.cancel.mutate(install.id)}
          onRetry={() => onRetry(install)}
          onDismiss={() => actions.dismiss.mutate(install.id)}
        />
      )}
      {view === 'done' && children}
    </div>
  );
}
