import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdvisorSetup, ProviderSetup } from '@spark-outpost/contracts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { Detail } from './Detail.tsx';
import { ProviderDefaults } from './ProviderDefaults.tsx';

const JEV_SENDS =
  "Pull request comments and check names, short facts about a chat's latest turn, and some file contents for the Map. Never keys, tool output or your chat history. TypeSafe does not train on it.";

function DefaultChoice({
  provider,
  isDefault,
  canMakeDefault,
}: {
  provider: ProviderSetup;
  isDefault: boolean;
  canMakeDefault: boolean;
}) {
  const queryClient = useQueryClient();
  const setupApi = usePlaceApi(createSetupApi);
  const makeDefault = useMutation({
    mutationFn: () => setupApi.updateProfile({ defaultProvider: provider.id }),
    onSuccess: (state) => queryClient.setQueryData(setupKey, state),
  });
  if (isDefault) {
    return <p className="pconf-muted">New chats start with {provider.name}.</p>;
  }
  if (!canMakeDefault) return null;
  return (
    <div className="pconf-actions">
      <button
        type="button"
        className="btn line sm"
        onClick={() => makeDefault.mutate()}
        disabled={makeDefault.isPending}
      >
        Make default
      </button>
      <small className="pconf-muted">New chats start with this provider.</small>
    </div>
  );
}

function AdvisorDefaults({ advisor }: { advisor: AdvisorSetup }) {
  const connection = advisor.connection;
  return (
    <>
      <dl className="conn-details">
        <Detail term="Model">
          {connection?.model ? <code>{connection.model}</code> : <span className="muted">—</span>}
        </Detail>
        <Detail term="Role">{advisor.role}</Detail>
        <Detail term="Sends">{JEV_SENDS}</Detail>
      </dl>
    </>
  );
}

interface DefaultsSectionProps {
  setup: ProviderSetup | AdvisorSetup;
  isDefault: boolean;
  canMakeDefault: boolean;
}

export function DefaultsSection({ setup, isDefault, canMakeDefault }: DefaultsSectionProps) {
  if ('role' in setup) return <AdvisorDefaults advisor={setup} />;
  if (!setup.connection) {
    return (
      <p className="pconf-muted">
        Connect {setup.name} to pick its model, mode and effort for new chats.
      </p>
    );
  }
  return (
    <>
      <ProviderDefaults provider={setup} connection={setup.connection} />
      <DefaultChoice provider={setup} isDefault={isDefault} canMakeDefault={canMakeDefault} />
    </>
  );
}
