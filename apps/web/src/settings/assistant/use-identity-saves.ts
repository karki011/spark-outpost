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

type IdentityField = keyof AssistantIdentity;
type FieldErrors = Record<IdentityField, string | null>;

export interface IdentitySaves {
  shown: AssistantIdentity;
  errors: FieldErrors;
  save(patch: IdentityPatch): Promise<boolean>;
}

const NO_ERRORS: FieldErrors = { name: null, face: null };

function withErrors(patch: IdentityPatch, error: string | null) {
  return (now: FieldErrors): FieldErrors => ({
    name: 'name' in patch ? error : now.name,
    face: 'face' in patch ? error : now.face,
  });
}

const SAVE_FAILED = 'Could not save. Try again.';

function without(saves: Saves, patch: IdentityPatch): readonly IdentityPatch[] {
  return saves.waiting.filter((entry) => entry !== patch);
}

export function useIdentitySaves(identity: AssistantIdentity): IdentitySaves {
  const queryClient = useQueryClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const shownBy = useRef(identity);
  const lastSent = useRef<AssistantIdentity | null>(null);
  const queued = useRef(0);
  const [saves, setSaves] = useState<Saves>({ waiting: [], confirmed: null });
  const [errors, setErrors] = useState<FieldErrors>(NO_ERRORS);
  useEffect(() => {
    shownBy.current = identity;
  }, [identity]);

  const lastSaved = (): AssistantIdentity =>
    lastSent.current ??
    queryClient.getQueryData<AssistantSettingsView>(assistantKeys.settings)?.identity ??
    shownBy.current;

  const send = async (patch: IdentityPatch): Promise<boolean> => {
    try {
      const view = await assistantApi.saveIdentity({ ...lastSaved(), ...patch });
      lastSent.current = view.identity;
      await queryClient.cancelQueries({ queryKey: assistantKeys.settings });
      const over = shownBy.current;
      queryClient.setQueryData(assistantKeys.settings, view);
      setSaves((now) => ({
        waiting: without(now, patch),
        confirmed: { over, value: view.identity },
      }));
      return true;
    } catch (failure) {
      setSaves((now) => ({ ...now, waiting: without(now, patch) }));
      setErrors(withErrors(patch, failure instanceof Error ? failure.message : SAVE_FAILED));
      return false;
    } finally {
      queued.current -= 1;
      if (queued.current === 0) lastSent.current = null;
    }
  };

  const save = (patch: IdentityPatch): Promise<boolean> => {
    setSaves((now) => ({ ...now, waiting: [...now.waiting, patch] }));
    setErrors(withErrors(patch, null));
    queued.current += 1;
    const sent = queue.current.then(() => send(patch));
    queue.current = sent;
    return sent;
  };

  const base = saves.confirmed?.over === identity ? saves.confirmed.value : identity;
  const shown = saves.waiting.reduce<AssistantIdentity>(
    (current, patch) => ({ ...current, ...patch }),
    base,
  );
  return { shown, errors, save };
}
