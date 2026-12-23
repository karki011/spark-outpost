// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { mockFetch, newClient } from './meetings-test-support.tsx';
import { PrepButton } from './PrepButton.tsx';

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
