import { z } from 'zod';

const point = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type Place = z.infer<typeof point> & { label: string };
export type Sky = { light: 'auto' | 'day' | 'night'; place: Place | null };
export const defaultSky: Sky = { light: 'auto', place: null };

export function placeAt(coords: GeolocationCoordinates, label = 'Near you'): Place {
  return rounded(point.parse(coords), label);
}
function rounded({ latitude, longitude }: z.infer<typeof point>, label: string) {
  return {
    latitude: Math.round(latitude * 10) / 10,
    longitude: Math.round(longitude * 10) / 10,
    label,
  };
}
async function get(url: URL, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Weather service unavailable');
  return response.json();
}
const cities = z.object({
  results: z
    .array(
      point.extend({
        name: z.string(),
        admin1: z.string().optional(),
        country: z.string().optional(),
      }),
    )
    .optional(),
});
export async function findCities(name: string, signal: AbortSignal) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name, count: '5' }).toString();
  return (cities.parse(await get(url, signal)).results ?? []).map((city) =>
    rounded(city, [city.name, city.admin1, city.country].filter(Boolean).join(', ')),
  );
}
export function condition(code: number) {
  if (code === 0 || code === 1) return 'Clear';
  if (code === 2 || code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Storm';
  return 'Rain';
}
const forecast = z.object({
  current: z.object({
    weather_code: z.int().min(0).max(99),
    is_day: z.union([z.literal(0), z.literal(1)]),
  }),
  daily: z.object({
    sunrise: z.array(z.number().nullable()),
    sunset: z.array(z.number().nullable()),
  }),
});
export type Forecast = z.infer<typeof forecast>;
export async function readWeather(place: Place, signal: AbortSignal) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: 'weather_code,is_day',
    daily: 'sunrise,sunset',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '1',
  }).toString();
  return forecast.parse(await get(url, signal));
}
export function isNight(now: Date, light: Sky['light'], weather?: Forecast) {
  if (light !== 'auto') return light === 'night';
  if (!weather) return now.getHours() < 6 || now.getHours() >= 18;
  const rise = weather.daily.sunrise[0],
    set = weather.daily.sunset[0];
  if (!rise || !set) return !weather.current.is_day;
  const seconds = now.getTime() / 1000;
  return seconds < rise || seconds >= set;
}
