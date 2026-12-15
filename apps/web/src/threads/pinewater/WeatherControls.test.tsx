// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useWeather, WeatherControls } from './WeatherControls.tsx';
import { readWeather } from './weather.ts';
import { useMapHidden } from './use-map-hidden.ts';

vi.mock('./use-map-hidden.ts', () => ({ useMapHidden: vi.fn(() => false) }));
vi.mock('./weather.ts', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  readWeather: vi.fn(),
}));

const hour = 60 * 60 * 1000;
const client = new QueryClient();
function mount() {
  return renderHook(
    () => useWeather({ light: 'auto', place: { latitude: 1, longitude: 1, label: 'Test' } }, false),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
  vi.mocked(useMapHidden).mockReturnValue(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reuses a forecast across views, refreshes at two hours and waits while minimized', async () => {
  vi.useFakeTimers();
  vi.mocked(readWeather).mockResolvedValue({
    current: { weather_code: 0, is_day: 1 },
    daily: { sunrise: [1], sunset: [2] },
  });
  const first = mount();
  await advance(hour);
  first.unmount();
  const next = mount();
  await advance(hour - 1);
  expect(readWeather).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(readWeather).toHaveBeenCalledTimes(2);
  vi.mocked(useMapHidden).mockReturnValue(true);
  next.rerender();
  await advance(3 * hour);
  expect(readWeather).toHaveBeenCalledTimes(2);
  vi.mocked(useMapHidden).mockReturnValue(false);
  next.rerender();
  expect(readWeather).toHaveBeenCalledTimes(3);
});

it('aborts in-flight weather on minimize and fetches on restore', async () => {
  vi.mocked(readWeather).mockImplementation(() => new Promise(() => {}));
  const view = mount();
  const signal = vi.mocked(readWeather).mock.calls[0]![1];
  vi.mocked(useMapHidden).mockReturnValue(true);
  view.rerender();
  expect(signal.aborted).toBe(true);
  vi.mocked(useMapHidden).mockReturnValue(false);
  view.rerender();
  expect(readWeather).toHaveBeenCalledTimes(2);
});

it('cancels a city lookup when the map is hidden', async () => {
  const fetch = vi.fn<typeof window.fetch>(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const controls = () => (
    <WeatherControls sky={{ light: 'auto', place: null }} onSky={vi.fn()} status="Local clock" />
  );
  const panel = render(controls());
  fireEvent.click(screen.getByRole('button', { name: 'Light and weather' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'City' }), {
    target: { value: 'Charlotte' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(fetch).toHaveBeenCalledTimes(1);
  const signal = fetch.mock.calls[0]![1]?.signal;
  vi.mocked(useMapHidden).mockReturnValue(true);
  panel.rerender(controls());
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByText('Finding cities…')).toBeNull();
});
