// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEETING_ID, detail, mockFetch, newClient } from '../meetings/meetings-test-support.tsx';
import { IslandRecording } from './IslandRecording.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(variant: 'line' | 'row', screenRequested = false) {
  const onOpen = vi.fn();
  const calls = mockFetch(({ path }) => {
    if (path === '/meetings/status')
      return {
        supported: true,
        available: true,
        reason: null,
        recordingId: MEETING_ID,
        screenRequested,
      };
    if (path === `/meetings/${MEETING_ID}`) return detail({ title: 'Pricing sync' });
    if (path === `/meetings/${MEETING_ID}/stop`) return detail({ title: 'Pricing sync' });
  });
  render(
    <QueryClientProvider client={newClient()}>
      <IslandRecording id={MEETING_ID} variant={variant} onOpen={onOpen} />
    </QueryClientProvider>,
  );
  return { onOpen, calls };
}

describe('the island while a meeting is being recorded', () => {
  it('says Recording with the meeting’s name, and its name opens the assistant', async () => {
    const { onOpen } = show('row');
    const region = screen.getByRole('region', { name: 'Recording' });
    expect(region.textContent).toContain('Recording');
    fireEvent.click(await screen.findByRole('button', { name: 'Pricing sync' }));
    expect(onOpen).toHaveBeenCalledWith(MEETING_ID);
  });

  it('offers Assistant on the hover line', () => {
    const { onOpen } = show('line');
    fireEvent.click(screen.getByRole('button', { name: 'Assistant' }));
    expect(onOpen).toHaveBeenCalledWith(MEETING_ID);
  });

  it('says when a phone asked for a screenshot, in an open panel too', async () => {
    const { onOpen } = show('row', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Review screenshot' }));
    expect(onOpen).toHaveBeenCalledWith(MEETING_ID);
  });

  it('stops that meeting from Stop', async () => {
    const { calls } = show('row');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ path: `/meetings/${MEETING_ID}/stop`, method: 'POST' }),
      ),
    );
  });
});
