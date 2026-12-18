import { SLACKCLI_SIGN_IN_COMMAND, type SlackcliStatus } from '@spark-outpost/contracts';

export const SLACKCLI_DESCRIPTION =
  'Let agents read and write Slack as you through slackcli, an unofficial tool that needs no Slack app.';

export type SlackcliStep = 'install' | 'sign_in' | 'sign_in_again' | 'unreachable' | 'ready';

export function slackcliStep(status: SlackcliStatus): SlackcliStep {
  if (!status.path) return 'install';
  if (!status.account) return 'sign_in';
  if (status.account.status === 'auth_failed') return 'sign_in_again';
  if (status.account.status === 'unreachable') return 'unreachable';
  return 'ready';
}

export function slackcliLine(status: SlackcliStatus): string {
  const step = slackcliStep(status);
  if (step === 'install') return SLACKCLI_DESCRIPTION;
  if (status.signingIn) return 'Waiting for you to sign in to Slack in the browser…';
  if (step === 'sign_in') return 'Installed. Sign in to Slack to finish.';
  if (step === 'sign_in_again') return 'The Slack sign-in ended. Sign in again.';
  if (step === 'unreachable') return 'Installed. Slack could not be reached to check the sign-in.';
  const { workspace, user } = status.account ?? { workspace: null, user: null };
  return `Signed in to ${workspace ?? 'Slack'} as ${user ?? 'you'}`;
}

export function signInCommand(file: string | null): string {
  if (!file) return SLACKCLI_SIGN_IN_COMMAND;
  const quoted = `'${file.replace(/'/g, `'\\''`)}'`;
  return SLACKCLI_SIGN_IN_COMMAND.replace(/^slackcli/, () => quoted);
}
