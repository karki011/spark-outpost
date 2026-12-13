import '../../teammates/teammate-sheet.css';
import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ASSISTANT_DEFAULT_NAME,
  ASSISTANT_NAME_MAX,
  faceFromName,
  type AssistantIdentity,
  type TeammateFace as Face,
} from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../../api/assistant.ts';
import { BlobScout } from '../../brand/BlobScout.tsx';
import { hostWords } from '../../desktop/host-words.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { FacePicker } from '../../teammates/FacePicker.tsx';
import { TeammateFace } from '../../teammates/TeammateFace.tsx';
import { SettingRow } from '../SettingRow.tsx';

export const IDENTITY_NAME_LABEL = 'Assistant name';
export const IDENTITY_FACE_LABEL = 'Assistant face';
export const IDENTITY_ROWS = [IDENTITY_NAME_LABEL, IDENTITY_FACE_LABEL];

const NAME_HINT = `Shown in the island’s Ask tab and on cards it raises or answers. Leave it empty to use ${ASSISTANT_DEFAULT_NAME}.`;
const FACE_HINT = 'Scout stays the app’s logo. This face is only for your assistant.';

function useIdentitySave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: assistantApi.saveIdentity,
    onSuccess: (view) => queryClient.setQueryData(assistantKeys.settings, view),
  });
}

function FacePreview({ face }: { face: Face | null }) {
  return face ? <TeammateFace face={face} size={28} /> : <BlobScout size={28} />;
}

export function AssistantIdentityRow({ identity }: { identity: AssistantIdentity }) {
  const nameId = useId();
  const nameHintId = useId();
  const faceHintId = useId();
  const pickerId = useId();
  const { remote } = useRemoteClient();
  const save = useIdentitySave();
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const saved = identity.name ?? '';
  const typed = draft ?? saved;
  const dirty = typed.trim() !== saved;
  const manageOnHost = `Manage on your ${hostWords().computer}.`;

  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || save.isPending) return;
    save.mutate(
      { name: typed.trim() || null, face: identity.face },
      { onSuccess: () => setDraft(null) },
    );
  };
  const saveFace = (face: Face | null) => save.mutate({ name: identity.name, face });

  if (remote) {
    return (
      <SettingRow label={IDENTITY_NAME_LABEL} hint={manageOnHost} hintId={nameHintId}>
        <span className="assistant-identity">
          <FacePreview face={identity.face} />
          <span>{identity.name ?? ASSISTANT_DEFAULT_NAME}</span>
        </span>
      </SettingRow>
    );
  }

  return (
    <>
      <SettingRow
        label={IDENTITY_NAME_LABEL}
        controlId={nameId}
        hint={save.error?.message ?? NAME_HINT}
        hintId={nameHintId}
      >
        <form className="assistant-identity" onSubmit={saveName}>
          <input
            id={nameId}
            className="inp"
            value={typed}
            maxLength={ASSISTANT_NAME_MAX}
            placeholder={ASSISTANT_DEFAULT_NAME}
            autoComplete="off"
            aria-describedby={nameHintId}
            aria-invalid={save.isError || undefined}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="btn sm" disabled={!dirty || save.isPending}>
            Save
          </button>
        </form>
      </SettingRow>
      <SettingRow label={IDENTITY_FACE_LABEL} hint={FACE_HINT} hintId={faceHintId}>
        <div className="assistant-identity">
          <FacePreview face={identity.face} />
          {identity.face && (
            <button
              type="button"
              className="btn ghost sm"
              disabled={save.isPending}
              onClick={() => saveFace(null)}
            >
              Use Scout
            </button>
          )}
          <button
            type="button"
            className="btn ghost sm"
            aria-expanded={picking}
            aria-controls={pickerId}
            aria-describedby={faceHintId}
            onClick={() => setPicking(!picking)}
          >
            Change face
          </button>
        </div>
      </SettingRow>
      {picking && (
        <div
          id={pickerId}
          className="assistant-face-picker"
          role="group"
          aria-label="Assistant face"
        >
          <FacePicker
            face={identity.face ?? faceFromName(identity.name ?? 'Scout')}
            onChange={saveFace}
          />
        </div>
      )}
    </>
  );
}
