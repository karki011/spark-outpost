import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';
import { useState } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { meetingPrepSchema, type MeetingPrep } from '@spark-outpost/contracts';
import { classifyFile, uploadAttachment } from '../api/attachments.ts';
import { usePlaceConnection } from '../places/PlaceScope.tsx';
import { ContextFields } from './ContextPane.tsx';
import { useKeptDraft } from './use-kept-draft.ts';
import { useMeetingStatus } from './use-meetings.ts';

type Props = { eventKey: string; end: string };
const prepKey = (eventKey: string) => ['meeting-prep', eventKey] as const;
const saveKey = (eventKey: string) => ['meeting-prep-save', eventKey] as const;
const uploadKey = (eventKey: string) => ['meeting-prep-upload', eventKey] as const;

type PrepDraft = { id: string; prep: MeetingPrep; edited: boolean };
type PickedFile = { file: File; draftId: string | undefined };

function usePrepDraft(eventKey: string) {
  const { draft, read, change } = useKeptDraft<PrepDraft>(['meeting-prep-draft', eventKey]);
  return {
    draft: draft?.prep ?? null,
    change: (saved: MeetingPrep, edit: (draft: MeetingPrep) => MeetingPrep) =>
      change((current) => ({
        id: current?.id ?? crypto.randomUUID(),
        prep: edit(current?.prep ?? saved),
        edited: true,
      })),
    begin: (saved: MeetingPrep) =>
      change((current) => current ?? { id: crypto.randomUUID(), prep: saved, edited: false })?.id,
    holds: (id: string | undefined) => id !== undefined && read()?.id === id,
    attach: (id: string | undefined, file: MeetingPrep['attachments'][number]) =>
      change((current) =>
        current && current.id === id
          ? {
              id: current.id,
              prep: { ...current.prep, attachments: [...current.prep.attachments, file] },
              edited: true,
            }
          : current,
      ),
    dropUnedited: (id: string | undefined) =>
      change((current) => (current?.id === id && !current?.edited ? null : current)),
    clear: () => change(() => null),
  };
}

function Editor({
  eventKey,
  end,
  initial,
  started,
  saving,
  done,
}: Props & { initial: MeetingPrep; started: boolean; saving: boolean; done: () => void }) {
  const edits = usePrepDraft(eventKey);
  const draft = edits.draft ?? initial;
  const setDraft = (edit: (draft: MeetingPrep) => MeetingPrep) => edits.change(initial, edit);
  const client = useQueryClient();
  const { request } = usePlaceConnection();
  const save = useMutation({
    mutationKey: saveKey(eventKey),
    mutationFn: () =>
      request(meetingPrepSchema, '/meeting-prep', {
        method: 'POST',
        body: JSON.stringify({
          eventKey,
          end,
          goal: draft.goal,
          userNotes: draft.userNotes,
          attachmentIds: draft.attachments.map((file) => file.id),
        }),
      }),
    onSuccess: (data) => {
      client.setQueryData(prepKey(eventKey), data);
      done();
    },
  });
  const upload = useMutation({
    mutationKey: uploadKey(eventKey),
    scope: { id: 'prep:' + eventKey },
    mutationFn: async ({ file, draftId }: PickedFile) => {
      if (!edits.holds(draftId)) return null;
      const classified = classifyFile(file);
      if ('error' in classified) throw new Error(classified.error);
      return uploadAttachment(file, { mediaType: classified.mediaType });
    },
    onSuccess: (added, { draftId }) => {
      if (added) edits.attach(draftId, added);
    },
    onError: (_error, { draftId }) => {
      const last = client.isMutating({ mutationKey: uploadKey(eventKey) }) === 1;
      if (last) edits.dropUnedited(draftId);
    },
  });
  const uploading = useIsMutating({ mutationKey: uploadKey(eventKey) }) > 0;
  function field(key: 'goal' | 'userNotes') {
    return {
      value: draft[key],
      failed: false,
      flush: () => {},
      change: (value: string) => setDraft((prev) => ({ ...prev, [key]: value })),
    };
  }
  return (
    <div className="mt mt-context">
      <p className="mt-hint" role={started ? 'status' : undefined}>
        {started
          ? 'Recording started without these edits. Copy what you need into the meeting’s Context pane.'
          : 'Save for this occurrence only. Spark adds this context to the recording and can share it with your meeting model.'}
      </p>
      <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <ContextFields
          attachments={draft.attachments}
          goal={field('goal')}
          notes={field('userNotes')}
          attach={{
            isPending: uploading,
            error: upload.error,
            mutateAsync: (file) => upload.mutateAsync({ file, draftId: edits.begin(initial) }),
          }}
          detach={{
            isPending: false,
            error: null,
            mutate: (id) =>
              setDraft((prev) => ({
                ...prev,
                attachments: prev.attachments.filter((file) => file.id !== id),
              })),
          }}
        />
      </fieldset>
      <button
        type="button"
        className="btn line sm"
        disabled={started || saving || uploading}
        onClick={() => save.mutate()}
      >
        {saving ? 'Saving…' : 'Save context'}
      </button>
      {save.error && <span role="alert">{save.error.message}</span>}
    </div>
  );
}

export function PrepButton(props: Props) {
  const status = useMeetingStatus();
  const { request } = usePlaceConnection();
  const started = status.data?.recordingEventKey === props.eventKey;
  const canPrepare = status.data?.supported === true && !started;
  const { draft, clear } = usePrepDraft(props.eventKey);
  const [open, setOpen] = useState(draft !== null);
  const saving = useIsMutating({ mutationKey: saveKey(props.eventKey) }) > 0;
  const { data, error, refetch } = useQuery({
    queryKey: prepKey(props.eventKey),
    queryFn: () =>
      request(
        meetingPrepSchema,
        '/meeting-prep?' + new URLSearchParams({ eventKey: props.eventKey }),
      ),
    enabled: canPrepare,
    gcTime: 0,
    retry: false,
  });
  if (!canPrepare && !(started && draft)) return null;
  const close = () => {
    clear();
    setOpen(false);
  };
  const initial = data ?? draft;
  const saved = data && (data.goal || data.userNotes || data.attachments.length);
  return (
    <div className="mt mt-context">
      <button
        type="button"
        className="btn ghost sm"
        aria-expanded={open}
        disabled={saving}
        onClick={() => {
          if (open) return close();
          if (error) void refetch();
          setOpen(true);
        }}
      >
        {open ? 'Cancel preparation' : saved ? 'Edit saved context' : 'Prepare meeting'}
      </button>
      {open &&
        (initial ? (
          <Editor {...props} initial={initial} started={started} saving={saving} done={close} />
        ) : error ? (
          <span role="alert">{error.message}</span>
        ) : (
          <LoadingBlob line="Opening context…" />
        ))}
    </div>
  );
}
