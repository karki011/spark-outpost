import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MenuItem } from '../conversations/MenuShell.tsx';
import { ToastHost } from '../conversations/Toast.tsx';
import { useToast } from '../conversations/use-toast.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { GearIcon, PlusIcon } from '../ui/icons.tsx';
import { usePageHidden } from '../ui/use-page-hidden.ts';
import { requestAddSpark } from './add-spark-request.ts';
import { requestRemoteTab } from '../phone/devices-tab.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createRemoteSparksApi, remoteSparkKeys } from './remote-sparks-api.ts';
import {
  ADD_SPARK_ITEM,
  MANAGE_SPARKS_ITEM,
  switcherPollMs,
  THIS_COMPUTER,
  waitingTotal,
} from './remote-sparks-copy.ts';
import { SparkIcon } from './SparkIcon.tsx';
import { SparkStatus } from './SparkStatus.tsx';
import { SwitcherButton } from './SwitcherButton.tsx';

const MENU_ICON_SIZE = 20;

export function SparkSwitcher({ onManage }: { onManage: () => void }) {
  const queryClient = useQueryClient();
  const remoteSparksApi = usePlaceApi(createRemoteSparksApi);
  const hidden = usePageHidden();
  const { remote, session } = useRemoteClient();
  const toaster = useToast();
  const { show } = toaster;
  const local = session !== undefined && !remote;
  const [menuOpen, setMenuOpen] = useState(false);
  const list = useQuery({
    queryKey: remoteSparkKeys.all,
    queryFn: remoteSparksApi.list,
    refetchInterval: (query) => switcherPollMs(query.state.data, hidden, menuOpen),
    enabled: local,
  });
  const open = useMutation({
    mutationFn: (id: string) => remoteSparksApi.open(id, 'here'),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: remoteSparkKeys.all }),
    onError: (error: Error) => show({ text: error.message }),
  });
  const sparks = list.data?.sparks ?? [];
  const shown = local && list.data?.available === true && sparks.length > 0;
  if (!shown && menuOpen) setMenuOpen(false);
  if (!shown || !list.data) return null;

  const own = list.data.local;
  const name = own.name ?? THIS_COMPUTER;
  return (
    <>
      <SwitcherButton
        name={name}
        customName={own.name}
        icon={own.icon}
        total={waitingTotal(sparks)}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (next) void queryClient.invalidateQueries({ queryKey: remoteSparkKeys.all });
        }}
      >
        {(closeMenu) => (
          <>
            <MenuItem
              icon={<SparkIcon icon={own.icon} size={MENU_ICON_SIZE} name={own.name} />}
              label={name}
              checked
              onSelect={closeMenu}
            />
            {sparks.map((spark) => (
              <MenuItem
                key={spark.id}
                icon={<SparkIcon icon={spark.icon} size={MENU_ICON_SIZE} name={spark.name} />}
                label={spark.name}
                trailing={<SparkStatus spark={spark} />}
                onSelect={() => {
                  closeMenu();
                  open.mutate(spark.id);
                }}
              />
            ))}
            <hr />
            <MenuItem
              icon={<PlusIcon />}
              label={ADD_SPARK_ITEM}
              onSelect={() => {
                closeMenu();
                requestAddSpark();
                requestRemoteTab('others');
                onManage();
              }}
            />
            <MenuItem
              icon={<GearIcon />}
              label={MANAGE_SPARKS_ITEM}
              onSelect={() => {
                closeMenu();
                requestRemoteTab('others');
                onManage();
              }}
            />
          </>
        )}
      </SwitcherButton>
      <ToastHost toaster={toaster} />
    </>
  );
}
