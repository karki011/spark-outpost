import { agentInstallActive, type AgentInstall } from '@spark-outpost/contracts';

export type InstallView = 'progress' | 'confirm' | 'failed' | 'done';

export function installView(
  install: AgentInstall | null,
  confirming: boolean,
  openedAt: number,
): InstallView | null {
  if (install && agentInstallActive(install.state)) return 'progress';
  if (confirming) return 'confirm';
  if (install?.state === 'failed') return 'failed';
  const justFinished = install?.finishedAt && Date.parse(install.finishedAt) >= openedAt;
  return install?.state === 'done' && justFinished ? 'done' : null;
}
