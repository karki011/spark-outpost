import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { desktopSpeech } from '../../voice/speech-bridge.ts';
import {
  wakeNameSchema,
  type AssistantIdentity,
  type AssistantIdentityPatch,
} from '@spark-outpost/contracts';
import { createAssistantApi, assistantKeys } from '../../api/assistant.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { keepIdentityReply, withIdentityPatch } from '../../api/assistant-cache.ts';

interface Confirmed {
  over: AssistantIdentity;
  value: AssistantIdentity;
}

interface Saves {
  waiting: readonly AssistantIdentityPatch[];
  confirmed: Confirmed | null;
}

type IdentityField = keyof AssistantIdentity;

interface FieldError {
  message: string;
  patch: AssistantIdentityPatch;
}
type FieldErrors = Record<IdentityField, FieldError | null>;

interface IdentitySaves {
  wakeWarning: boolean;
  shown: AssistantIdentity;
  errors: FieldErrors;
  save(patch: AssistantIdentityPatch): Promise<boolean>;
}

const FIELDS: readonly IdentityField[] = ['name', 'face'];
const NO_ERRORS: FieldErrors = { name: null, face: null };
const SAVE_FAILED = 'Could not save. Try again.';

function fieldsOf(patch: AssistantIdentityPatch): IdentityField[] {
  return FIELDS.filter((field) => patch[field] !== undefined);
}

function withErrors(fields: readonly IdentityField[], error: FieldError | null) {
  return (now: FieldErrors): FieldErrors => ({
    name: fields.includes('name') ? error : now.name,
    face: fields.includes('face') ? error : now.face,
  });
}

function without(saves: Saves, patch: AssistantIdentityPatch): readonly AssistantIdentityPatch[] {
  return saves.waiting.filter((entry) => entry !== patch);
}

export function useIdentitySaves(identity: AssistantIdentity): IdentitySaves {
  const assistantApi = usePlaceApi(createAssistantApi);
  const queryClient = useQueryClient();
  const [wakeWarning, setWakeWarning] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const shownBy = useRef(identity);
  const latest = useRef<Partial<Record<IdentityField, AssistantIdentityPatch>>>({});
  const [saves, setSaves] = useState<Saves>({ waiting: [], confirmed: null });
  const [errors, setErrors] = useState<FieldErrors>(NO_ERRORS);
  useEffect(() => {
    shownBy.current = identity;
  }, [identity]);

  const send = async (patch: AssistantIdentityPatch): Promise<boolean> => {
    try {
      const view = await assistantApi.saveIdentity(patch);
      await queryClient.cancelQueries({ queryKey: assistantKeys.settings });
      const over = shownBy.current;
      const value = keepIdentityReply(queryClient, patch, view);
      setSaves((now) => ({ waiting: without(now, patch), confirmed: { over, value } }));
      if (patch.name !== undefined) {
        const speech = desktopSpeech();
        const status = await speech?.status().catch(() => null);
        if (speech && status?.settings.wakeName) {
          const name = wakeNameSchema.safeParse(view.identity.name).data ?? null;
          const next = await speech.update({ wakeName: name }).catch(() => null);
          setWakeWarning(!next || next.settings.wakeName !== name);
        } else {
          setWakeWarning(false);
        }
      }
      return true;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : SAVE_FAILED;
      const current = fieldsOf(patch).filter((field) => latest.current[field] === patch);
      setSaves((now) => ({ ...now, waiting: without(now, patch) }));
      setErrors(withErrors(current, { message, patch }));
      return false;
    }
  };

  const save = (patch: AssistantIdentityPatch): Promise<boolean> => {
    const fields = fieldsOf(patch);
    for (const field of fields) latest.current[field] = patch;
    setSaves((now) => ({ ...now, waiting: [...now.waiting, patch] }));
    setErrors(withErrors(fields, null));
    const sent = queue.current.then(() => send(patch));
    queue.current = sent;
    return sent;
  };

  const base = saves.confirmed?.over === identity ? saves.confirmed.value : identity;
  const shown = saves.waiting.reduce(withIdentityPatch, base);
  return { shown, errors, save, wakeWarning };
}
