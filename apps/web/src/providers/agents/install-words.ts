import {
  type AgentInstall,
  type AgentInstallMethod,
  type AgentInstallReason,
  type AgentInstallStep,
  type AgentRefusal,
  type InstalledAgent,
  type RegistryAgent,
  type CustomAgent,
} from '@spark-outpost/contracts';
import { formatBytes } from '../../api/attachments.ts';

const METHOD_WORDS: Record<AgentInstallMethod, string> = {
  download: 'download, checked by sha256',
  npx: 'runs with npx, not checked',
  uvx: 'runs with uvx, not checked',
};

export function registryFacts(agent: RegistryAgent): string {
  return [
    agent.maker,
    agent.version,
    agent.license,
    agent.method ? METHOD_WORDS[agent.method] : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function refusalLinkWords(refusal: AgentRefusal, maker: string): string {
  if (refusal.code === 'needs_npx') return 'Get Node.js';
  if (refusal.code === 'needs_uvx') return 'Get uv';
  return `Get it from ${maker}`;
}

export function packageWarning(method: AgentInstallMethod | null): string | null {
  if (method === 'npx') {
    return 'Runs from npm’s servers each time. Spark does not check this package.';
  }
  if (method === 'uvx') {
    return 'Runs from PyPI’s servers each time. Spark does not check this package.';
  }
  return null;
}

const STEP_WORDS: Record<AgentInstallStep, string> = {
  starting: 'Getting ready',
  downloading: 'Downloading',
  checking: 'Checking the sha256',
  unpacking: 'Unpacking',
  testing: 'Starting it to test it',
};

const FAILED_WORDS: Record<AgentInstallStep, string> = {
  starting: 'getting ready',
  downloading: 'downloading',
  checking: 'checking the download',
  unpacking: 'unpacking',
  testing: 'testing it',
};

const KIND_WORDS: Record<AgentInstall['kind'], { doing: string; failed: string; done: string }> = {
  install: { doing: 'Installing', failed: 'install', done: 'Installed' },
  update: { doing: 'Updating', failed: 'update', done: 'Updated' },
  reinstall: { doing: 'Reinstalling', failed: 'reinstall', done: 'Reinstalled' },
};

type Named = Pick<AgentInstall, 'kind' | 'name' | 'version'>;

export function installingTitle({ kind, name, version }: Named): string {
  return `${KIND_WORDS[kind].doing} ${name} ${kind === 'update' ? 'to ' : ''}${version}`;
}

export function installedTitle({ kind, name, version }: Named): string {
  return `${KIND_WORDS[kind].done} ${name} ${kind === 'update' ? 'to ' : ''}${version}`;
}

export function stepWords(state: AgentInstall['state']): string | null {
  return state in STEP_WORDS ? STEP_WORDS[state as AgentInstallStep] : null;
}

export function receivedWords({
  receivedBytes,
  totalBytes,
}: Pick<AgentInstall, 'receivedBytes' | 'totalBytes'>): string {
  return totalBytes === null
    ? formatBytes(receivedBytes)
    : `${formatBytes(receivedBytes)} of ${formatBytes(totalBytes)}`;
}

export function receivedPercent({
  receivedBytes,
  totalBytes,
}: Pick<AgentInstall, 'receivedBytes' | 'totalBytes'>): number | null {
  if (totalBytes === null) return null;
  return Math.min(100, Math.floor((receivedBytes / totalBytes) * 100));
}

const NEXT_ACTION: Record<AgentInstallReason, string | null> = {
  offline: 'Check your internet connection, then try again.',
  refused_address: 'Get it from its maker, then add it by its command.',
  server_error: 'Try again in a few minutes.',
  too_large: 'Get it from its maker, then add it by its command.',
  no_space: 'Free some disk space, then try again.',
  wrong_size: 'Try again. If it keeps failing, ask its maker.',
  wrong_checksum: 'Try again. If it keeps failing, ask its maker.',
  bad_archive: 'Get it from its maker, then add it by its command.',
  unsafe_archive: 'Get it from its maker, then add it by its command.',
  command_missing: 'Get it from its maker, then add it by its command.',
  program_missing: 'Install that program, then try again.',
  test_failed: 'Try the update again later.',
  interrupted: null,
  unexpected: 'Try again.',
};

interface FailureWords {
  title: string;
  message: string;
  next: string | null;
}

export function failureWords(install: AgentInstall): FailureWords | null {
  const { failure, kind, name } = install;
  if (!failure) return null;
  const next = NEXT_ACTION[failure.reason];
  return {
    title: `Couldn’t ${KIND_WORDS[kind].failed} ${name}: stopped while ${FAILED_WORDS[failure.step]}`,
    message: failure.message,
    next: /try again/i.test(failure.message) ? null : next,
  };
}

export function versionLine(
  installed: Pick<InstalledAgent, 'version' | 'updateAvailable'>,
): string {
  return installed.updateAvailable
    ? `${installed.version} installed · ${installed.updateAvailable} in the registry`
    : `${installed.version} installed`;
}

const CHECK_STALE_MS = 48 * 60 * 60 * 1000;

export interface VersionMark {
  tone: 'ok' | 'warn' | 'update' | 'note';
  label: string;
}

export function versionMark(installed: InstalledAgent, now: number): VersionMark {
  const { state, method, updateAvailable, updateNote, checkedAt } = installed;
  if (state === 'missing_file') return { tone: 'warn', label: 'Missing file' };
  if (state === 'missing_program') return { tone: 'warn', label: `Needs ${method}` };
  if (updateAvailable) return { tone: 'update', label: `Update to ${updateAvailable}` };
  if (updateNote?.kind === 'refused') {
    return { tone: 'note', label: `Spark can’t install ${updateNote.version}` };
  }
  if (updateNote?.kind === 'unlisted') return { tone: 'note', label: 'Not in the registry' };
  if (!checkedAt || now - Date.parse(checkedAt) > CHECK_STALE_MS) {
    return { tone: 'note', label: 'Not checked lately' };
  }
  return { tone: 'ok', label: 'Up to date' };
}

export function finishedWords(
  install: Named,
  { lastTest }: Pick<CustomAgent, 'lastTest'>,
): { ok: boolean; title: string; next: string | null } {
  const title = installedTitle(install);
  if (!lastTest?.problem) return { ok: true, title, next: null };
  if (lastTest.problem === 'needs_sign_in') {
    return { ok: false, title: `${title}, but it needs sign-in`, next: 'Sign in under Test.' };
  }
  return { ok: false, title: `${title}, but its test failed`, next: lastTest.message };
}

export function spokenInstall(install: AgentInstall): string | null {
  if (install.state === 'done') return finishedWords(install, { lastTest: install.test }).title;
  const failure = failureWords(install);
  return failure ? `${failure.title}. ${failure.message}` : stepWords(install.state);
}
