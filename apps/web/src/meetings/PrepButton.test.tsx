// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { mockFetch, newClient } from './meetings-test-support.tsx';
import { PrepButton } from './PrepButton.tsx';

const uploads = vi.hoisted(() => ({
  finish: (_file: unknown): void => undefined,
  fail: (_error: Error): void => undefined,
}));
vi.mock('../api/attachments.ts', async (original) => ({
  ...(await original<object>()),
  uploadAttachment: () =>
    new Promise((resolve, reject) => {
      uploads.finish = resolve;
      uploads.fail = reject;
    }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('prepares only the selected calendar occurrence without starting a recording', async () => {
  const eventKey = 'weekly@2030-01-01T12:00:00Z';
  const end = '2030-01-01T13:00:00Z';
  const calls = mockFetch(({ path, method }) => {
    if (path === '/meetings/status')
      return { supported: true, available: true, reason: null, recordingId: null };
    if (path.startsWith('/meeting-prep'))
      return { goal: method === 'POST' ? 'Interview' : '', userNotes: '', attachments: [] };
  });
  render(
    <QueryClientProvider client={newClient()}>
      <PrepButton eventKey={eventKey} end={end} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Prepare meeting'));
  fireEvent.change(await screen.findByLabelText('Goal'), { target: { value: 'Interview' } });
  fireEvent.click(screen.getByText('Save context'));
  expect(await screen.findByText('Edit saved context')).toBeTruthy();
  expect(calls.filter((c) => c.method === 'POST')).toEqual([
    {
      path: '/meeting-prep',
      method: 'POST',
      body: { goal: 'Interview', userNotes: '', attachmentIds: [], eventKey, end },
    },
  ]);
});

it('cannot be cancelled while the context is being saved', async () => {
  let finish: (value: unknown) => void = () => undefined;
  mockFetch(({ path, method }) => {
    if (path === '/meetings/status')
      return { supported: true, available: true, reason: null, recordingId: null };
    if (method === 'POST')
      return new Promise((resolve) => {
        finish = resolve;
      });
    return { goal: '', userNotes: '', attachments: [] };
  });
  render(
    <QueryClientProvider client={newClient()}>
      <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Prepare meeting'));
  const cancel = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel preparation' });
  fireEvent.click(await screen.findByText('Save context'));
  await waitFor(() => expect(cancel.disabled).toBe(true));
  finish({ goal: 'Interview', userNotes: '', attachments: [] });
  expect(await screen.findByText('Edit saved context')).toBeTruthy();
});

it('takes no edits in a reopened event until its save has finished', async () => {
  let finish: (value: unknown) => void = () => undefined;
  mockFetch(({ path, method }) => {
    if (path === '/meetings/status')
      return { supported: true, available: true, reason: null, recordingId: null };
    if (method === 'POST')
      return new Promise((resolve) => {
        finish = resolve;
      });
    return { goal: '', userNotes: '', attachments: [] };
  });
  const client = newClient();
  const event = () =>
    render(
      <QueryClientProvider client={client}>
        <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
      </QueryClientProvider>,
    );
  const first = event();
  fireEvent.click(await screen.findByText('Prepare meeting'));
  fireEvent.change(await screen.findByLabelText('Goal'), { target: { value: 'Interview' } });
  fireEvent.click(screen.getByText('Save context'));
  await screen.findByText('Saving…');
  first.unmount();
  event();
  const goal = await screen.findByLabelText<HTMLInputElement>('Goal');
  expect(goal.closest('fieldset')?.disabled).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Saving…' }).disabled).toBe(true);
  finish({ goal: 'Interview', userNotes: '', attachments: [] });
  await waitFor(() => expect(client.isMutating()).toBe(0));
});

it('keeps unsaved edits when the event closes or its recording starts', async () => {
  const eventKey = 'weekly@2030-01-01T12:00:00Z';
  let recording = false;
  mockFetch(({ path }) =>
    path === '/meetings/status'
      ? {
          supported: true,
          available: true,
          reason: null,
          recordingId: recording ? crypto.randomUUID() : null,
          ...(recording ? { recordingEventKey: eventKey } : {}),
        }
      : { goal: '', userNotes: '', attachments: [] },
  );
  const client = newClient();
  const event = () =>
    render(
      <QueryClientProvider client={client}>
        <PrepButton eventKey={eventKey} end="2030-01-01T13:00:00Z" />
      </QueryClientProvider>,
    );
  const first = event();
  fireEvent.click(await screen.findByText('Prepare meeting'));
  fireEvent.change(await screen.findByLabelText('Goal'), { target: { value: 'Interview' } });
  first.unmount();
  event();
  expect((await screen.findByLabelText<HTMLInputElement>('Goal')).value).toBe('Interview');
  recording = true;
  await client.invalidateQueries();
  expect(await screen.findByText(/Recording started without these edits/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Goal').value).toBe('Interview');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save context' }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByText('Cancel preparation'));
  expect(screen.queryByLabelText('Goal')).toBeNull();
});

it('drops a file that finishes uploading after its preparation was cancelled', async () => {
  mockFetch(({ path }) =>
    path === '/meetings/status'
      ? { supported: true, available: true, reason: null, recordingId: null }
      : { goal: '', userNotes: '', attachments: [] },
  );
  const { container } = render(
    <QueryClientProvider client={newClient()}>
      <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
    </QueryClientProvider>,
  );
  const attach = async (name: string) => {
    await screen.findByLabelText('Goal');
    const picker = container.querySelector('input[type=file]');
    if (!picker) throw new Error('missing file picker');
    fireEvent.change(picker, {
      target: { files: [new File(['notes'], name, { type: 'text/plain' })] },
    });
    const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save context' });
    await waitFor(() => expect(save().disabled).toBe(true));
    await waitFor(() => expect(uploads.finish).not.toBe(idle));
    return () => {
      uploads.finish({ id: crypto.randomUUID(), name, mediaType: 'text/plain', size: 5 });
      uploads.finish = idle;
      return waitFor(() => expect(save().disabled).toBe(false));
    };
  };
  const idle = uploads.finish;
  fireEvent.click(await screen.findByText('Prepare meeting'));
  const finishOld = await attach('old.txt');
  fireEvent.click(screen.getByText('Cancel preparation'));
  fireEvent.click(await screen.findByText('Prepare meeting'));
  fireEvent.change(await screen.findByLabelText('Goal'), { target: { value: 'Interview' } });
  await finishOld();
  expect(screen.queryByText('old.txt')).toBeNull();
  const finishNew = await attach('new.txt');
  await finishNew();
  expect(await screen.findByText('new.txt')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Goal').value).toBe('Interview');
});

it('keeps no draft when an upload fails and nothing was edited', async () => {
  mockFetch(({ path }) =>
    path === '/meetings/status'
      ? { supported: true, available: true, reason: null, recordingId: null }
      : { goal: '', userNotes: '', attachments: [] },
  );
  const client = newClient();
  const event = () =>
    render(
      <QueryClientProvider client={client}>
        <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
      </QueryClientProvider>,
    );
  const first = event();
  fireEvent.click(await screen.findByText('Prepare meeting'));
  await screen.findByLabelText('Goal');
  const picker = first.container.querySelector('input[type=file]');
  if (!picker) throw new Error('missing file picker');
  const before = uploads.fail;
  fireEvent.change(picker, {
    target: { files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })] },
  });
  await waitFor(() => expect(uploads.fail).not.toBe(before));
  uploads.fail(new Error('Upload failed.'));
  expect(await screen.findByText(/Upload failed\./)).toBeTruthy();
  first.unmount();
  event();
  expect(await screen.findByText('Prepare meeting')).toBeTruthy();
  expect(screen.queryByLabelText('Goal')).toBeNull();
});

it('keeps edits when an upload fails before the saved context has loaded', async () => {
  let reopened = false;
  mockFetch(({ path }) => {
    if (path === '/meetings/status')
      return { supported: true, available: true, reason: null, recordingId: null };
    return reopened ? new Promise(() => undefined) : { goal: '', userNotes: '', attachments: [] };
  });
  const client = newClient();
  const event = () =>
    render(
      <QueryClientProvider client={client}>
        <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
      </QueryClientProvider>,
    );
  const first = event();
  fireEvent.click(await screen.findByText('Prepare meeting'));
  fireEvent.change(await screen.findByLabelText('Goal'), { target: { value: 'Interview' } });
  first.unmount();
  client.removeQueries({ queryKey: ['meeting-prep'] });
  reopened = true;
  const second = event();
  await screen.findByLabelText('Goal');
  const picker = second.container.querySelector('input[type=file]');
  if (!picker) throw new Error('missing file picker');
  const before = uploads.fail;
  fireEvent.change(picker, {
    target: { files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })] },
  });
  await waitFor(() => expect(uploads.fail).not.toBe(before));
  uploads.fail(new Error('Upload failed.'));
  expect(await screen.findByText(/Upload failed\./)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Goal').value).toBe('Interview');
  second.unmount();
  event();
  expect((await screen.findByLabelText<HTMLInputElement>('Goal')).value).toBe('Interview');
});

it('stays cancelled and uploads no more of the picked files', async () => {
  mockFetch(({ path }) =>
    path === '/meetings/status'
      ? { supported: true, available: true, reason: null, recordingId: null }
      : { goal: '', userNotes: '', attachments: [] },
  );
  const client = newClient();
  const event = () =>
    render(
      <QueryClientProvider client={client}>
        <PrepButton eventKey="weekly@2030-01-01T12:00:00Z" end="2030-01-01T13:00:00Z" />
      </QueryClientProvider>,
    );
  const first = event();
  fireEvent.click(await screen.findByText('Prepare meeting'));
  await screen.findByLabelText('Goal');
  const picker = first.container.querySelector('input[type=file]');
  if (!picker) throw new Error('missing file picker');
  const file = (name: string) => new File(['notes'], name, { type: 'text/plain' });
  const added = (name: string) => ({ id: name, name, mediaType: 'text/plain', size: 5 });
  const before = uploads.finish;
  fireEvent.change(picker, { target: { files: [file('one.txt'), file('two.txt')] } });
  await waitFor(() => expect(uploads.finish).not.toBe(before));
  fireEvent.click(screen.getByText('Cancel preparation'));
  const finishOne = uploads.finish;
  finishOne(added('one.txt'));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(uploads.finish).toBe(finishOne);
  first.unmount();
  event();
  expect(await screen.findByText('Prepare meeting')).toBeTruthy();
});

it('allows preparation for another occurrence while recording', async () => {
  const current = 'weekly@2030-01-01T12:00:00Z';
  const next = 'weekly@2030-01-08T12:00:00Z';
  mockFetch(({ path }) =>
    path === '/meetings/status'
      ? {
          supported: true,
          available: true,
          reason: null,
          recordingId: crypto.randomUUID(),
          recordingEventKey: current,
        }
      : { goal: '', userNotes: '', attachments: [] },
  );
  render(
    <QueryClientProvider client={newClient()}>
      <section aria-label="Current">
        <PrepButton eventKey={current} end="2030-01-01T13:00:00Z" />
      </section>
      <section aria-label="Next">
        <PrepButton eventKey={next} end="2030-01-08T13:00:00Z" />
      </section>
    </QueryClientProvider>,
  );
  expect(
    (await screen.findByText('Prepare meeting')).closest('section')?.getAttribute('aria-label'),
  ).toBe('Next');
});
