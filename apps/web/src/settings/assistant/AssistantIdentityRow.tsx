import '../../teammates/teammate-sheet.css';
import { useId, useState, type FormEvent } from 'react';
import {
  ASSISTANT_DEFAULT_NAME,
  ASSISTANT_NAME_MAX,
  faceFromName,
  type AssistantIdentity,
  type TeammateFace as Face,
} from '@spark-outpost/contracts';
import { BlobScout } from '../../brand/BlobScout.tsx';
import { hostWords } from '../../desktop/host-words.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { FacePicker } from '../../teammates/FacePicker.tsx';
import { TeammateFace } from '../../teammates/TeammateFace.tsx';
import { SettingsHero } from '../SettingsHero.tsx';
import { SettingRow } from '../SettingRow.tsx';
import { useIdentitySaves } from './use-identity-saves.ts';

export const IDENTITY_NAME_LABEL = 'Assistant name';
export const IDENTITY_FACE_LABEL = 'Assistant face';
export const IDENTITY_ROWS = [IDENTITY_NAME_LABEL, IDENTITY_FACE_LABEL];

const NAME_HINT = `Shown in the island’s Ask tab and on cards it raises or answers. Leave it empty to use ${ASSISTANT_DEFAULT_NAME}.`;
const FACE_HINT = 'Scout stays the app’s logo. This face is only for your assistant.';

function FacePreview({ face }: { face: Face | null }) {
  return face ? <TeammateFace face={face} size={28} /> : <BlobScout size={28} />;
}

export function AssistantIdentityRow({ identity }: { identity: AssistantIdentity }) {
  const nameId = useId();
  const nameHintId = useId();
  const faceHintId = useId();
  const pickerId = useId();
  const { remote } = useRemoteClient();
  const saves = useIdentitySaves(identity);
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { name, face } = saves.shown;
  const saved = name ?? '';
  const typed = draft ?? saved;
  const dirty = typed.trim() !== saved;
  const failedName = saves.errors.name;
  const nameError =
    failedName && failedName.patch.name === (typed.trim() || null) ? failedName.message : null;
  const faceError = saves.errors.face?.message ?? null;
  const manageOnHost = `Manage on your ${hostWords().computer}.`;

  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return;
    const sent = typed.trim();
    void saves.save({ name: sent || null }).then((ok) => {
      if (ok) setDraft((current) => (current?.trim() === sent ? null : current));
    });
  };
  const saveFace = (picked: Face | null) => void saves.save({ face: picked });

  if (remote) {
    return (
      <SettingRow label={IDENTITY_NAME_LABEL} inline hint={manageOnHost} hintId={nameHintId}>
        <SettingsHero
          icon={<FacePreview face={identity.face} />}
          title={identity.name ?? ASSISTANT_DEFAULT_NAME}
          subtitle="Your personal assistant"
        />
      </SettingRow>
    );
  }

  return (
    <details className="settings-group identity-editor">
      <summary>
        <SettingsHero
          icon={<FacePreview face={face} />}
          title={saved || ASSISTANT_DEFAULT_NAME}
          subtitle="Your personal assistant"
        >
          <span className="btn sm">Edit</span>
        </SettingsHero>
      </summary>
      <SettingRow
        label={IDENTITY_NAME_LABEL}
        controlId={nameId}
        inline={Boolean(nameError) || saves.wakeWarning}
        hint={
          nameError ??
          (saves.wakeWarning ? 'Name saved. Check the wake phrase in Voice settings.' : NAME_HINT)
        }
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
            aria-invalid={nameError !== null || undefined}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="btn sm" disabled={!dirty}>
            Save
          </button>
        </form>
      </SettingRow>
      <SettingRow
        label={IDENTITY_FACE_LABEL}
        inline={Boolean(faceError)}
        hint={faceError ?? FACE_HINT}
        hintId={faceHintId}
      >
        <div className="assistant-identity">
          <FacePreview face={face} />
          {face && (
            <button
              type="button"
              className="btn ghost sm"
              aria-describedby={faceHintId}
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
          aria-describedby={faceHintId}
        >
          <FacePicker face={face ?? faceFromName(name ?? 'Scout')} onChange={saveFace} />
        </div>
      )}
    </details>
  );
}
