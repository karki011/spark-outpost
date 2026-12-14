import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssistantIdentity, AssistantSettingsView } from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../../api/assistant.ts';

export type IdentityPatch = Partial<AssistantIdentity>;

interface Confirmed {
  over: AssistantIdentity;
  value: AssistantIdentity;
}

interface Saves {
  waiting: readonly IdentityPatch[];
  confirmed: Confirmed | null;
}

export interface IdentitySaves {
  shown: AssistantIdentity;
  error: string | null;
  save(patch: IdentityPatch): Promise<boolean>;
}

const SAVE_FAILED = 'Could not save. Try again.';

function without(saves: Saves, patch: IdentityPatch): readonly IdentityPatch[] {
  return saves.waiting.filter((entry) => entry !== patch);
}

export function useIdentitySaves(identity: AssistantIdentity): IdentitySaves {
  const queryClient = useQueryClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const shownBy = useRef(identity);
  const [saves, setSaves] = useState<Saves>({ waiting: [], confirmed: null });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    shownBy.current = identity;
  }, [identity]);

  const lastSaved = (): AssistantIdentity =>
    queryClient.getQueryData<AssistantSettingsView>(assistantKeys.settings)?.identity ??
    shownBy.current;

  const send = async (patch: IdentityPatch): Promise<boolean> => {
    try {
      const view = await assistantApi.saveIdentity({ ...lastSaved(), ...patch });
      const over = shownBy.current;
      queryClient.setQueryData(assistantKeys.settings, view);
      setSaves((now) => ({
        waiting: without(now, patch),
        confirmed: { over, value: view.identity },
      }));
      return true;
    } catch (failure) {
      setSaves((now) => ({ ...now, waiting: without(now, patch) }));
      setError(failure instanceof Error ? failure.message : SAVE_FAILED);
      return false;
    }
  };

  const save = (patch: IdentityPatch): Promise<boolean> => {
    setSaves((now) => ({ ...now, waiting: [...now.waiting, patch] }));
    setError(null);
    const sent = queue.current.then(() => send(patch));
    queue.current = sent;
    return sent;
  };

  const base = saves.confirmed?.over === identity ? saves.confirmed.value : identity;
  const shown = saves.waiting.reduce<AssistantIdentity>(
    (current, patch) => ({ ...current, ...patch }),
    base,
  );
  return { shown, error, save };
}
