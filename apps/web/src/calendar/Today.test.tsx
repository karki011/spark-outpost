// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarStatus } from '@spark-outpost/contracts';
import {
  MEETING_ID,
  detail,
  item,
  mockFetch,
  newClient,
} from '../meetings/meetings-test-support.tsx';
import { Today } from './Today.tsx';
import { status } from './test-fixtures.ts';
import { openTodayMeeting } from './today-request.ts';

vi.mock('../meetings/MeetingAsk.tsx', () => ({ MeetingAsk: () => null }));

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(calendar: CalendarStatus, supported: boolean) {
  mockFetch(({ path }) => {
    if (path === '/calendar/status') return calendar;
    if (path === '/meetings/status') {
      return { supported, available: supported, reason: null, recordingId: null };
    }
    if (path.startsWith('/meetings?')) return { items: [item()], nextBefore: null };
    if (path === `/meetings/${MEETING_ID}`) return detail();
  });
  render(
    <QueryClientProvider client={newClient()}>
      <Today chats={[]} onStartChat={() => undefined} onOpenChat={() => undefined} />
    </QueryClientProvider>,
  );
}

const disconnected = status({ connected: false });

describe('Today with no calendar connected', () => {
  it('opens on the connect splash and keeps Transcripts with New meeting', async () => {
    show(disconnected, true);
    const calendar = await screen.findByRole('tab', { name: 'Calendar' });
    expect(calendar.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Connect calendar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Transcripts' }));
    expect(await screen.findByRole('button', { name: 'New meeting' })).toBeTruthy();
  });

  it('shows the connect splash on the Calendar tab, with no calendar toolbar', async () => {
    show(disconnected, true);
    await screen.findByRole('tab', { name: 'Calendar' });
    expect(screen.getByRole('button', { name: 'Connect calendar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refresh now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New event' })).toBeNull();
    expect(screen.queryByText('Month')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Transcripts' })).toBeTruthy();
  });

  it('opens a requested meeting in Transcripts', async () => {
    openTodayMeeting(MEETING_ID);
    show(disconnected, true);
    expect(await screen.findByRole('region', { name: 'Open meeting' })).toBeTruthy();
    const transcripts = screen.getByRole('tab', { name: 'Transcripts' });
    expect(transcripts.getAttribute('aria-selected')).toBe('true');
  });

  it('shows only the connect splash where meetings are not supported', async () => {
    show(disconnected, false);
    expect(await screen.findByRole('button', { name: 'Connect calendar' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Transcripts' })).toBeNull();
  });

  it('shows only the Mac app note in a plain browser', async () => {
    show(status({ supported: false, helper: null }), true);
    expect(await screen.findByRole('heading', { name: 'Today lives in the Mac app' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Transcripts' })).toBeNull();
  });
});
