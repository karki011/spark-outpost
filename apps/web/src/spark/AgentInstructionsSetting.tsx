import { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Profile } from '@spark-outpost/contracts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { useSettingFocus } from '../settings/setting-focus.ts';
import { hostWords } from '../desktop/host-words.ts';

export const INSTRUCTIONS_LABEL = 'Custom instructions';

export function AgentInstructionsSetting({ profile }: { profile: Profile }) {
  const id = useId();
  const fileId = useId();
  const { remote } = usePaneRemote();
  const client = useQueryClient();
  const setupApi = usePlaceApi(createSetupApi);
  const [text, setText] = useState(profile.agentInstructions ?? '');
  const [file, setFile] = useState(profile.agentInstructionsFile ?? '');
  const [fileOpen, setFileOpen] = useState(Boolean(profile.agentInstructionsFile));
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useSettingFocus(INSTRUCTIONS_LABEL, form, field);
  const save = useMutation({
    mutationFn: () =>
      setupApi.updateProfile({
        agentInstructions: text,
        ...(!remote ? { agentInstructionsFile: file } : {}),
      }),
    onSuccess: (state) => client.setQueryData(setupKey, state),
  });
  const fileError =
    file === (profile.agentInstructionsFile ?? '') ? profile.agentInstructionsFileError : null;
  const changed =
    text !== (profile.agentInstructions ?? '') || file !== (profile.agentInstructionsFile ?? '');
  return (
    <form
      ref={form}
      className="spark-instructions"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending && changed) save.mutate();
      }}
    >
      <fieldset disabled={save.isPending} aria-label="Agent instructions">
        <label htmlFor={id}>{INSTRUCTIONS_LABEL}</label>
        <textarea
          ref={field}
          id={id}
          className="inp"
          rows={3}
          maxLength={8000}
          value={text}
          placeholder="How would you like your agent to work?"
          onChange={(event) => {
            save.reset();
            setText(event.target.value);
          }}
        />
        {!remote && (
          <details open={fileOpen} onToggle={(event) => setFileOpen(event.currentTarget.open)}>
            <summary>Use an instruction file</summary>
            <label htmlFor={fileId}>Instructions file path</label>
            <input
              id={fileId}
              className="inp"
              value={file}
              maxLength={4096}
              placeholder="~/Documents/agent-instructions.md"
              onChange={(event) => {
                save.reset();
                setFile(event.target.value);
              }}
            />
            {fileError && (
              <small role="alert">
                This file can’t be read: {fileError}. Sessions go on without it.
              </small>
            )}
          </details>
        )}
        {remote && profile.agentInstructionsFileSet && (
          <p className="spark-instructions-remote">
            An instruction file is set on your {hostWords().computer}.
          </p>
        )}
        <div className="spark-instructions-save">
          <button type="submit" className="btn line sm" disabled={!changed}>
            {save.isPending ? 'Saving…' : 'Save instructions'}
          </button>
          <small role={save.isError ? 'alert' : 'status'}>
            {save.isError
              ? save.error.message
              : `Sent to your agent when a session starts. Files are read from this ${hostWords().computer}.`}
          </small>
        </div>
      </fieldset>
    </form>
  );
}
