import type { Profile } from '@spark-outpost/contracts';
import { MacPermissions } from './MacPermissions.tsx';
import { useSpeechStatus } from '../voice/speech-bridge.ts';
import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';
import '../providers/providers.css';
import './full-disk-access.css';
import './mac-control.css';

export const MAC_CONTROL_LABEL = 'Let agents control other Mac apps';

const SWITCH_INFO = {
  lead: 'Agents read other Mac apps through the Accessibility tree and press their buttons and menus, one app per chat.',
  items: [
    {
      label: 'Always asks',
      text: 'The first use of an app in a chat, and any send, delete, submit or publish.',
    },
    {
      label: 'Never',
      text: 'Purchases, transfers, new accounts, System Settings, passwords, web browsers and Spark itself.',
    },
    {
      label: 'Leaves the Mac',
      text: 'What the agent reads in an app goes to the chat’s model provider.',
    },
  ],
};

export function MacControlSection({ profile }: { profile: Profile }) {
  const voice = useSpeechStatus();
  return (
    <div className="mac-control">
      <ProfileSwitchSetting
        inline
        enabled={profile.macControl}
        label={MAC_CONTROL_LABEL}
        info={SWITCH_INFO}
        doc={{ page: 'mac-control', heading: 'turn-it-on' }}
        hint={(on) =>
          on
            ? 'New turns can read and press in one app per chat. What they read goes to the model provider.'
            : 'Off. Agents can’t see or use other apps.'
        }
        toUpdate={(value) => ({ macControl: value })}
      />
      <MacPermissions enabled={profile.macControl} screen={voice?.screenGranted} />
      <div className="fda-note">
        A panel shows which app is in use. Move the pointer or type in that app to pause. Press{' '}
        <kbd>⌃⌥⌘.</kbd> to stop.
      </div>
    </div>
  );
}
