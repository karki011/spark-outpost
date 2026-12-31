import { useQuery } from '@tanstack/react-query';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ProfileSwitchSetting } from '../settings/ProfileSwitchSetting.tsx';

export const HEARTBEAT_LABEL = 'Send anonymous heartbeat';

const HEARTBEAT_HINT =
  'Once a day Spark sends a random install ID, app version and OS. Cloudflare adds the country. No chats, code, names or IP addresses.';

const HEARTBEAT_INFO =
  'It tells the Spark Outpost team how many people use the app and where. While it is off, nothing is sent.';

export function HeartbeatSetting() {
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  if (!setup.data) return null;
  return (
    <ProfileSwitchSetting
      enabled={setup.data.profile.heartbeat}
      label={HEARTBEAT_LABEL}
      info={HEARTBEAT_INFO}
      doc={{ page: 'mac-privacy', heading: 'anonymous-heartbeat' }}
      hint={HEARTBEAT_HINT}
      toUpdate={(value) => ({ heartbeat: value })}
    />
  );
}
