import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rememberRemoteClient } from '../app/connection/remote-hint.ts';
import { usePlaceApi, usePlaceConnection } from '../places/PlaceScope.tsx';
import { createPhoneApi, phoneKeys, remoteSession } from './phone-api.ts';
import { SESSION_FRESH_MS, type RemoteClient } from './use-remote-client.ts';

export function usePaneRemote(): RemoteClient {
  const connection = usePlaceConnection();
  const phoneApi = usePlaceApi(createPhoneApi);
  const local = connection.place.kind === 'local';
  const session = useQuery({
    queryKey: phoneKeys.session,
    queryFn: async () => {
      if (!local) return remoteSession(connection);
      const found = await phoneApi.session();
      rememberRemoteClient(found.remote, found.host);
      return found;
    },
    staleTime: SESSION_FRESH_MS,
  });
  useEffect(() => {
    if (local && session.data) rememberRemoteClient(session.data.remote, session.data.host);
  }, [local, session.data]);
  const remote = !local || (session.data?.remote ?? false);
  const switches = session.data?.switches;
  return {
    remote,
    allows: (name) => !remote || (switches?.[name] ?? true),
    session: session.data,
  };
}
