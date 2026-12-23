import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';
import { useState } from 'react';
import {
  skipToken,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { meetingPrepSchema, type MeetingPrep } from '@spark-outpost/contracts';
import { request } from '../api/client.ts';
import { classifyFile, uploadAttachment } from '../api/attachments.ts';
import { ContextFields } from './ContextPane.tsx';
import { useMeetingStatus } from './use-meetings.ts';

type Props = { eventKey: string; end: string };
const prepKey = (eventKey: string) => ['meeting-prep', eventKey] as const;
const saveKey = (eventKey: string) => ['meeting-prep-save', eventKey] as const;

function usePrepDraft(eventKey: string) {
  const client = useQueryClient();
  const queryKey = ['meeting-prep-draft', eventKey];
  const { data: draft } = useQuery<MeetingPrep | null>({
    queryKey,
    queryFn: skipToken,
    initialData: null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return {
    draft: draft ?? null,
    change: (saved: MeetingPrep, edit: (draft: MeetingPrep) => MeetingPrep) =>
      client.setQueryData<MeetingPrep | null>(queryKey, (current) => edit(current ?? saved)),
    clear: () => client.setQueryData<MeetingPrep | null>(queryKey, null),
  };
}

function Editor({
  eventKey,
  end,
  initial,
  started,
  done,
}: Props & { initial: MeetingPrep; started: boolean; done: () => void }) {
  const edits = usePrepDraft(eventKey);
  const draft = edits.draft ?? initial;
  const setDraft = (edit: (draft: MeetingPrep) => MeetingPrep) => edits.change(initial, edit);
  const client = useQueryClient();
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
    scope: { id: 'prep:' + eventKey },
    mutationFn: async (file: File) => {
      const classified = classifyFile(file);
      if ('error' in classified) throw new Error(classified.error);
      const added = await uploadAttachment(file, { mediaType: classified.mediaType });
      setDraft((prev) => ({ ...prev, attachments: [...prev.attachments, added] }));
    },
  });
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
      <fieldset disabled={save.isPending} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <ContextFields
          attachments={draft.attachments}
          goal={field('goal')}
          notes={field('userNotes')}
          attach={upload}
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
        disabled={started || save.isPending || upload.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending ? 'Saving…' : 'Save context'}
      </button>
      {save.error && <span role="alert">{save.error.message}</span>}
    </div>
  );
}

export function PrepButton(props: Props) {
  const status = useMeetingStatus();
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
          <Editor {...props} initial={initial} started={started} done={close} />
        ) : error ? (
          <span role="alert">{error.message}</span>
        ) : (
          <LoadingBlob line="Opening context…" />
        ))}
    </div>
  );
}
