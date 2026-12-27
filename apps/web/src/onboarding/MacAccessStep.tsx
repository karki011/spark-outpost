import { desktopMacControl } from '../desktop/desktop-bridge.ts';
import { FullDiskAccess } from '../settings/FullDiskAccess.tsx';
import { MacPermissions } from '../settings/MacPermissions.tsx';
import { ProfileSwitchSetting } from '../settings/ProfileSwitchSetting.tsx';
export function MacAccessStep({
  enabled,
  screen,
}: {
  enabled: boolean;
  screen: boolean | undefined;
}) {
  return (
    <>
      <h2 id="onbTitle">Mac access</h2>
      <p className="lede">Choose what Spark can use on this Mac. You can change access anytime.</p>
      {desktopMacControl() ? (
        <>
          <ProfileSwitchSetting
            inline
            enabled={enabled}
            label="Mac control"
            hint="Let Spark act on this Mac. You can pause at any time."
            info={{
              items: [],
              lead: 'Content you approve for an agent may go to your AI provider. Turn this off in Settings → Assistant → Mac control.',
            }}
            toUpdate={(macControl) => ({ macControl })}
          />
          <MacPermissions enabled={enabled} screen={screen} />
        </>
      ) : (
        <FullDiskAccess />
      )}
    </>
  );
}
