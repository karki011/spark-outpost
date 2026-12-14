import type { QueryClient } from '@tanstack/react-query';
import type {
  AssistantIdentity,
  AssistantIdentityPatch,
  AssistantSettingsView,
} from '@spark-outpost/contracts';
import { assistantKeys } from './assistant.ts';

export function keepSettingsReply(queryClient: QueryClient, view: AssistantSettingsView): void {
  queryClient.setQueryData<AssistantSettingsView>(assistantKeys.settings, (cached) =>
    cached ? { ...view, identity: cached.identity } : view,
  );
}

export function withIdentityPatch(
  identity: AssistantIdentity,
  patch: AssistantIdentityPatch,
): AssistantIdentity {
  return {
    name: patch.name === undefined ? identity.name : patch.name,
    face: patch.face === undefined ? identity.face : patch.face,
  };
}

function savedFields(patch: AssistantIdentityPatch, saved: AssistantIdentity) {
  return {
    ...(patch.name === undefined ? {} : { name: saved.name }),
    ...(patch.face === undefined ? {} : { face: saved.face }),
  };
}

export function keepIdentityReply(
  queryClient: QueryClient,
  patch: AssistantIdentityPatch,
  view: AssistantSettingsView,
): AssistantIdentity {
  const next = queryClient.setQueryData<AssistantSettingsView>(assistantKeys.settings, (cached) =>
    cached
      ? { ...cached, identity: { ...cached.identity, ...savedFields(patch, view.identity) } }
      : view,
  );
  return next?.identity ?? view.identity;
}
