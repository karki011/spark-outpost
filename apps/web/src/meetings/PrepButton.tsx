import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { meetingPrepSchema, type MeetingPrep } from '@spark-outpost/contracts';
import { request } from '../api/client.ts';
import { classifyFile, uploadAttachment } from '../api/attachments.ts';
import { ContextFields } from './ContextPane.tsx';
import { useMeetingStatus } from './use-meetings.ts';

type Props = { eventKey: string; end: string };
const prepKey = (eventKey: string) => ['meeting-prep', eventKey] as const;

function Editor({
  eventKey,
  end,
  initial,
  done,
}: Props & { initial: MeetingPrep; done: () => void }) {
  const [draft, setDraft] = useState(initial);
  const client = useQueryClient();
  const save = useMutation({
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
      <p className="mt-hint">
        Save for this occurrence only. Spark adds this context to the recording and can share it
        with your meeting model.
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
        disabled={save.isPending || upload.isPending}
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
  const canPrepare = Boolean(
    status.data?.supported && status.data.recordingEventKey !== props.eventKey,
  );
  const [open, setOpen] = useState(false);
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
  if (!canPrepare) return null;
  const saved = data && (data.goal || data.userNotes || data.attachments.length);
  return (
    <div className="mt mt-context">
      <button
        type="button"
        className="btn ghost sm"
        aria-expanded={open}
        onClick={() => {
          if (error && !open) void refetch();
          setOpen(!open);
        }}
      >
        {open ? 'Cancel preparation' : saved ? 'Edit saved context' : 'Prepare meeting'}
      </button>
      {open &&
        (error ? (
          <span role="alert">{error.message}</span>
        ) : data ? (
          <Editor {...props} initial={data} done={() => setOpen(false)} />
        ) : (
          <LoadingBlob line="Opening context…" />
        ))}
    </div>
  );
}
