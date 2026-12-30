import { useQuery } from '@tanstack/react-query';
import { providerName } from '@spark-outpost/contracts';
import { createSetupApi, setupKey } from '../../api/setup.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { UserBlob } from '../../brand/UserBlob.tsx';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { SparkSwitcher } from '../../remote-sparks/SparkSwitcher.tsx';
import { ComputerLinksMenu } from '../../remote-sparks/ComputerLinks.tsx';
import { LockButton } from '../../app-lock/LockButton.tsx';
import { SIDEBAR_LOCK_ICON } from '../SidebarLock.tsx';
import { useNavigation } from './navigation-context.ts';
import { planItems, asOfText, mostUsed, usePlanUsage } from '../../usage/plan-usage.ts';
import { PlanRing } from '../PlanRing.tsx';

export function RailProfile({
  onSelect,
  details = false,
  phone = false,
}: {
  onSelect: () => void;
  details?: boolean;
  phone?: boolean;
}) {
  const { mood, onView, onSettings } = useNavigation();
  const { remote } = useRemoteClient();
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const name = setup.data?.profile.displayName.trim() || 'You';
  const { plans, now } = usePlanUsage(
    setup.data?.providers.filter((p) => p.connection).map((p) => p.id) ?? [],
  );
  const readings = plans.filter((p) => p.windows.length).sort((a, b) => mostUsed(b) - mostUsed(a));
  const avatar = <UserBlob displayName={name} size={26} mood={mood} />;
  if (!details)
    return (
      <PlanRing name={name} open={onSelect} readings={readings} now={now}>
        {avatar}
        {phone && <span>{name}</span>}
      </PlanRing>
    );
  return (
    <div className="nav-profile">
      <button
        className="rail-link"
        type="button"
        onClick={() => {
          onSelect();
          onSettings();
        }}
      >
        {avatar}
        {name}
      </button>
      {readings.map((plan) => (
        <section key={plan.provider}>
          <b>{providerName(plan.provider)}</b>
          {planItems(plan, now).map((item) => (
            <div key={item.label}>
              <p>
                {item.label} · {item.text}
              </p>
              {item.percent != null && (
                <progress aria-label={item.label} max={100} value={item.percent} />
              )}
            </div>
          ))}
          <small>{asOfText(plan)}</small>
        </section>
      ))}
      {remote ? (
        <ComputerLinksMenu />
      ) : (
        <SparkSwitcher
          onManage={() => {
            onSelect();
            onView('phone');
          }}
        />
      )}
      {!remote && (
        <LockButton className="rail-link" beforeLock={onSelect} onlyWhenReady>
          {SIDEBAR_LOCK_ICON} Lock Spark
        </LockButton>
      )}
    </div>
  );
}
