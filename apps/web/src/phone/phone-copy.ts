import type {
  PushFailure,
  RemoteAuditEntry,
  RemotePasskey,
  TailscaleState,
} from '@spark-outpost/contracts';
import { hostWords } from '../desktop/host-words.ts';
import { countLabel } from '../ui/count-label.ts';

export function passkeyPurpose(): string {
  return `Lets this device sign in again in another browser without going back to your ${hostWords().computer}.`;
}
export const PASSKEY_SAVE = 'Save a passkey for this device';
export const PASSKEY_SAVED = 'Passkey saved. In another browser, choose Sign in with a passkey.';
export const PASSKEY_NOT_SAVED = 'No passkey was saved. Try again when you are ready.';
export const PASSKEY_EXISTS = 'This device already has a passkey there.';
export const PASSKEY_UNSUPPORTED = 'This browser cannot save passkeys.';
export function passkeyOff(): string {
  return `Passkey sign-in is turned off on your ${hostWords().computer}.`;
}
export const NOTIFY_LABEL = 'Notify this device';
export const NOTIFY_PURPOSE =
  'Get a notification here when a chat waits for your approval or answer. It shows the chat title and what is waiting, nothing more.';
export const NOTIFY_HOME_SCREEN =
  'On iPhone and iPad, notifications need iOS 16.4 or later and Spark Outpost on the Home Screen. Save a passkey here first, then tap Share, Add to Home Screen, open it and sign in with the passkey.';
export const NOTIFY_UNSUPPORTED = 'This browser cannot show notifications from Spark Outpost.';
export function notifyOff(): string {
  return `Notifications are turned off on your ${hostWords().computer}.`;
}
export const NOTIFY_BLOCKED =
  'Notifications are blocked for this site. Allow them in the browser or system settings, then try again.';
export const NOTIFY_NOT_ALLOWED = 'Notifications were not allowed on this device.';
export const NOTIFY_FAILED = 'Notifications could not be turned on. Try again.';
export const NOTIFY_ON = 'This device gets a notification when a chat needs you.';
export const CONTACT_LABEL = 'Sender contact';
export const CONTACT_PURPOSE =
  'Apple, Google, Mozilla and Microsoft receive this contact with every notification, so they can reach whoever sends it. Leave it empty to use the Spark Outpost project page. Your tailnet name is never used.';

export function pushFailureLine(failure: PushFailure): string {
  const device = failure.deviceName ?? 'a device';
  if (failure.reason === 'BadJwtToken') {
    return `The last notification to ${device} was refused: the push service did not accept the sender contact. Set a contact you own.`;
  }
  const code = failure.reason ?? (failure.status === null ? null : `status ${failure.status}`);
  return `The last notification to ${device} could not be delivered${code ? ` (${code})` : ''}.`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function passkeyName(passkey: RemotePasskey): string {
  return passkey.label ?? 'Passkey';
}

export function passkeySummary(passkeys: readonly RemotePasskey[]): string | null {
  const newest = passkeys.at(-1);
  if (!newest) return null;
  const names = [...new Set(passkeys.flatMap((passkey) => passkey.label ?? []))];
  const parts = [
    countLabel(passkeys.length, 'passkey'),
    ...(names.length > 0 ? [names.join(', ')] : []),
    `added ${shortDate(newest.createdAt)}`,
    ...(passkeys.some((passkey) => passkey.synced) ? ['synced to other devices'] : []),
  ];
  return parts.join(' · ');
}

export interface StatusCopy {
  title: string;
  step: string | null;
  link?: { label: string; href: string };
}

export function statusCopy(state: TailscaleState): StatusCopy {
  switch (state.status) {
    case 'not_installed':
      return {
        title: 'Tailscale is not installed',
        step: `Install Tailscale on this ${hostWords().computer} and on the other device, and sign in to both with the same account.`,
        link: { label: 'Get Tailscale', href: 'https://tailscale.com/download' },
      };
    case 'signed_out':
      return {
        title: 'Tailscale is not signed in',
        step: `Open Tailscale on this ${hostWords().computer}, sign in and connect.`,
      };
    case 'https_off':
      return {
        title: 'HTTPS certificates are off',
        step: 'In the Tailscale admin console, open DNS and turn on HTTPS Certificates.',
        link: { label: 'Open DNS settings', href: 'https://login.tailscale.com/admin/dns' },
      };
    case 'off':
      return {
        title: 'Remote control is off',
        step:
          state.message ??
          'Turn it on to reach Spark Outpost from devices on your own tailnet. Nothing is public.',
      };
    case 'on':
      return { title: 'Remote control is on', step: null };
    case 'error':
      return { title: 'Remote control needs a look', step: state.message };
  }
}

export function reachLine(count: number | null): string | null {
  if (count === null) return null;
  if (count === 0) return 'No device is paired yet.';
  return `${countLabel(count, 'device')} can reach this ${hostWords().computer}.`;
}

export function statusHeadline(state: TailscaleState, deviceCount: number | null): string {
  const title = statusCopy(state).title;
  if (state.status !== 'on') return title;
  const reach = reachLine(deviceCount);
  return reach ? `${title}. ${reach}` : `${title}.`;
}

export function onNote(): string {
  return `Only devices on your own tailnet. Nothing is public, and the work stays on this ${hostWords().computer}.`;
}

function named(entry: RemoteAuditEntry): string {
  const fromDetail = entry.detail.deviceName;
  return entry.deviceName ?? (typeof fromDetail === 'string' ? fromDetail : 'A device');
}

function pairingPageLine(entry: RemoteAuditEntry): string {
  switch (entry.detail.reason) {
    case 'revoked':
      return `${named(entry)} asked to pair again (it was removed on this ${hostWords().computer})`;
    case 'unused':
      return `${named(entry)} asked to pair again (not used for 30 days)`;
    case 'unknown':
      return `A device that was paired before asked to pair again (this ${hostWords().computer} does not know its sign-in)`;
    default:
      return 'A device with no sign-in opened the pairing page';
  }
}

function passkeyRefusedLine(entry: RemoteAuditEntry): string {
  if (!entry.deviceName) return 'A passkey sign-in was refused';
  const unused = entry.detail.reason === 'device_unused' ? ' (not used for 30 days)' : '';
  return `A passkey sign-in for ${entry.deviceName} was refused${unused}`;
}

function passkeySignInLine(entry: RemoteAuditEntry): string {
  const line = `${named(entry)} signed in with a passkey`;
  return entry.detail.counter === 'regressed'
    ? `${line}. Its use count went backwards: remove its passkeys if this was not you`
    : line;
}

function notificationLine(entry: RemoteAuditEntry): string {
  const device = named(entry);
  if (entry.detail.outcome === 'gone') return `${device} no longer takes notifications`;
  if (entry.detail.outcome === 'failed') {
    const reason = typeof entry.detail.reason === 'string' ? `: ${entry.detail.reason}` : '';
    return `A notification to ${device} failed${reason}`;
  }
  return `Sent a notification to ${device}`;
}

function modelsSwitchedLine(entry: RemoteAuditEntry): string {
  const { from, to } = entry.detail;
  if (typeof from !== 'string' || typeof to !== 'string') return 'Saved model choices were moved';
  return `Saved model choices moved from ${from} to ${to}`;
}

export function activityLine(entry: RemoteAuditEntry): string {
  const device = named(entry);
  switch (entry.action) {
    case 'hostname_changed':
      return entry.detail.on === true ? 'Remote control turned on' : 'Remote control turned off';
    case 'switches_changed':
      return 'What paired devices can do was changed';
    case 'card_answering_changed':
      return 'Where cards can be answered was changed';
    case 'card_step_up':
      return `${device} confirmed a card with its passkey`;
    case 'card_step_up_failed':
      return `A passkey confirmation from ${device} was refused`;
    case 'pairing_started':
      return `Pairing started on this ${hostWords().computer}`;
    case 'pairing_submitted':
      return `${device} asked to pair`;
    case 'pairing_failed':
      return 'A pairing code was refused';
    case 'pairing_confirmed':
      return `Pairing confirmed for ${device}`;
    case 'pairing_denied':
      return `Pairing denied for ${device}`;
    case 'device_paired':
      return `${device} paired`;
    case 'device_paired_again':
      return `${device} paired again`;
    case 'pairing_page_shown':
      return pairingPageLine(entry);
    case 'device_renamed':
      return `Device renamed to ${device}`;
    case 'device_revoked':
      return `${device} revoked`;
    case 'devices_disconnected':
      return 'All devices disconnected';
    case 'device_passkey_added':
      return `${device} saved a passkey`;
    case 'device_passkey_sign_in':
      return passkeySignInLine(entry);
    case 'device_passkeys_removed':
      return `Passkeys removed for ${device}`;
    case 'passkey_sign_in_failed':
      return passkeyRefusedLine(entry);
    case 'notification_sent':
      return notificationLine(entry);
    case 'push_contact_changed':
      return 'The notification sender contact was changed';
    case 'folder_created':
      return `${device} made a new folder`;
    case 'models_switched':
      return modelsSwitchedLine(entry);
    case 'request':
      return `${device} made a change`;
    case 'refused':
      return `${device} was refused`;
  }
}

export function activityDetail(entry: RemoteAuditEntry): string | null {
  if (entry.action === 'folder_created' && typeof entry.detail.folder === 'string') {
    return entry.detail.folder;
  }
  if (!entry.method || !entry.path) return null;
  const status = entry.status === null ? '' : ` · ${entry.status}`;
  return `${entry.method} ${entry.path}${status}`;
}
