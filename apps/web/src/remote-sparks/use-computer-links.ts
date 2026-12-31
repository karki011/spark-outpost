import { useQuery } from '@tanstack/react-query';
import type { RemoteSparkLinks } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { usePageHidden } from '../ui/use-page-hidden.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createRemoteSparksApi, remoteSparkKeys } from './remote-sparks-api.ts';
import { computerLinksPollMs } from './remote-sparks-copy.ts';

export function useComputerLinks(): RemoteSparkLinks | null {
  const remoteSparksApi = usePlaceApi(createRemoteSparksApi);
  const hidden = usePageHidden();
  const { session } = useRemoteClient();
  const allowed =
    session?.remote === true &&
    session.device?.kind === 'browser' &&
    session.switches.otherComputers;
  const links = useQuery({
    queryKey: remoteSparkKeys.links,
    queryFn: remoteSparksApi.links,
    refetchInterval: computerLinksPollMs(hidden),
    enabled: allowed,
  });
  if (!allowed || !links.data || links.data.sparks.length === 0) return null;
  return links.data;
}
