import { it, expect } from 'vitest';
import { condition, isNight } from './weather.ts';

it('uses device time without a forecast and respects manual settings', () => {
  const time = (hour: number) => new Date(2026, 1, 1, hour);
  expect([5, 6, 17, 18].map((h) => isNight(time(h), 'auto'))).toEqual([true, false, false, true]);
  expect(isNight(time(2), 'day')).toBe(false);
  expect(isNight(time(12), 'night')).toBe(true);
});
it('uses the selected location sunrise and sunset or its polar day indicator', () => {
  const sky = {
    current: { weather_code: 0, is_day: 1 as const },
    daily: { sunrise: [100], sunset: [300] },
  };
  expect([99, 100, 299, 300].map((t) => isNight(new Date(t * 1000), 'auto', sky))).toEqual([
    true,
    false,
    false,
    true,
  ]);
  expect(isNight(new Date(0), 'auto', { ...sky, daily: { sunrise: [null], sunset: [null] } })).toBe(
    false,
  );
});
it('maps forecast types to quiet weather effects', () => {
  expect([0, 3, 45, 61, 71, 85, 96].map(condition)).toEqual([
    'Clear',
    'Cloudy',
    'Fog',
    'Rain',
    'Snow',
    'Snow',
    'Storm',
  ]);
});
