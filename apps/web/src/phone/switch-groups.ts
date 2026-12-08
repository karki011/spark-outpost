import {
  REMOTE_MAC_ONLY_SWITCHES,
  REMOTE_SIGN_IN_SWITCHES,
  REMOTE_SWITCH_GROUPS,
  REMOTE_SWITCH_LABELS,
  type RemoteSwitch,
  type RemoteSwitchGroup,
  type RemoteSwitches,
} from '@spark-outpost/contracts';
import { hostWords } from '../desktop/host-words.ts';

export function hostOnlyLine(): string {
  return `The Browser pane, preview, shell tabs and starting a Terminal session stay on the ${hostWords().computer}.`;
}

export const NOTIFY_UPDATES_NOTE =
  'Sends only the chat title and "Finished" or "Failed". Works only while "Notify when a chat needs you" is on.';

export function notifyAwayOnlyNote(): string {
  return `Holds alerts while you used the keyboard or mouse in the last 2 minutes and the screen is unlocked, then sends what is still unread when you step away. Needs the ${hostWords().app}.`;
}

export const OTHER_COMPUTERS_NOTE =
  'Shows a paired device the names and addresses of the computers saved here, as links. Each computer still asks that device to pair.';

export const ARTIFACT_SHARE_NOTE =
  'Lets a paired device make and stop a link anyone can open, as Share… does here. Works only while "Open artifacts" is on.';

const NEEDS_NOTIFICATIONS: readonly RemoteSwitch[] = ['notifyUpdates', 'notifyAwayOnly'];

export function switchWaitsOn(id: RemoteSwitch, switches: RemoteSwitches): boolean {
  if (switches[id]) return false;
  if (NEEDS_NOTIFICATIONS.includes(id)) return !switches.notifications;
  return id === 'artifactShare' && !switches.artifacts;
}

export const SHOWN_SWITCHES = (Object.keys(REMOTE_SWITCH_LABELS) as RemoteSwitch[]).filter(
  (id) => !REMOTE_MAC_ONLY_SWITCHES.includes(id) && !REMOTE_SIGN_IN_SWITCHES.includes(id),
);

export interface ShownGroup extends Omit<RemoteSwitchGroup, 'switches'> {
  switches: RemoteSwitch[];
}

export function shownGroups(): ShownGroup[] {
  return REMOTE_SWITCH_GROUPS.map((group) => ({
    ...group,
    switches: group.switches.filter((id) => SHOWN_SWITCHES.includes(id)),
  })).filter((group) => group.switches.length > 0);
}

const PREFERENCES: readonly RemoteSwitch[] = ['notifyAwayOnly'];

export function groupCount(ids: readonly RemoteSwitch[], switches: RemoteSwitches): string {
  const counted = ids.filter((id) => !PREFERENCES.includes(id));
  const on = counted.filter((id) => switches[id]).length;
  if (on === 0) return 'All off';
  if (on === counted.length) return 'All on';
  return `${on} of ${counted.length} on`;
}

export function labelsByState(switches: RemoteSwitches): { allowed: string[]; off: string[] } {
  const allowed: string[] = [];
  const off: string[] = [];
  for (const id of SHOWN_SWITCHES.filter((shown) => !PREFERENCES.includes(shown))) {
    (switches[id] ? allowed : off).push(REMOTE_SWITCH_LABELS[id]);
  }
  return { allowed, off };
}
