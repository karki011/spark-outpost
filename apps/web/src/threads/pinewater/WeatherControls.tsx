import './weather.css';
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CloudIcon } from '../../ui/icons.tsx';
import { Segmented } from '../../ui/Segmented.tsx';
import { ModalFrame } from '../../ui/ModalFrame.tsx';
import { useMapHidden } from './use-map-hidden.ts';
import {
  condition,
  findCities,
  isNight,
  placeAt,
  readWeather,
  type Place,
  type Sky,
} from './weather.ts';

const FORECAST_MS = 2 * 60 * 60 * 1000;

export interface SkyProps {
  sky: Sky;
  onSky: React.Dispatch<React.SetStateAction<Sky>>;
}
export function useWeather({ light, place }: Sky, covered: boolean) {
  const hidden = useMapHidden() || covered;
  const [now, tick] = useState(() => new Date());
  useEffect(() => {
    if (hidden) return;
    const update = () => tick(new Date());
    update();
    const timer = setInterval(update, 60000);
    return () => clearInterval(timer);
  }, [hidden]);
  const query = useQuery({
    queryKey: hidden
      ? ['pinewater-weather', 'paused']
      : ['pinewater-weather', place?.latitude, place?.longitude],
    queryFn: async ({ signal }) => {
      if (!place) return null;
      try {
        return await readWeather(place, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        return null;
      }
    },
    enabled: !!place && !hidden,
    gcTime: FORECAST_MS,
    retry: false,
    staleTime: FORECAST_MS,
    refetchInterval: ({ state }) => {
      if (state.fetchStatus !== 'idle' || !state.dataUpdatedAt) return false;
      const remaining = state.dataUpdatedAt + FORECAST_MS - Date.now();
      return remaining > 0 ? remaining : FORECAST_MS;
    },
  });
  const weather = place ? (query.data ?? undefined) : undefined;
  const night = isNight(now, light, weather);
  const effect = weather ? condition(weather.current.weather_code) : undefined;
  const status = place
    ? query.isError || query.data === null
      ? 'Weather unavailable'
      : (effect ?? 'Checking weather…')
    : 'Local clock';
  return { night, effect, status, paused: hidden };
}

function WeatherPanel({
  sky,
  onSky,
  status,
  close,
}: SkyProps & { status: string; close: () => void }) {
  const heading = useId();
  const locateButton = useRef<HTMLButtonElement>(null);
  const [city, setCity] = useState('');
  const [message, setMessage] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const request = useRef<AbortController | null>(null);
  const hidden = useMapHidden();
  useEffect(() => {
    if (hidden) return;
    return () => request.current?.abort();
  }, [hidden]);
  function begin(text: string) {
    request.current?.abort();
    request.current = new AbortController();
    setPlaces([]);
    if (text)
      request.current.signal.addEventListener('abort', () => setMessage(''), { once: true });
    setMessage(text);
    return request.current.signal;
  }
  function locate() {
    const signal = begin('Finding your location…');
    const failed = () => {
      if (!signal.aborted) setMessage('Location unavailable. Search for a city instead.');
    };
    if (!navigator.geolocation) return failed();
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (signal.aborted) return;
        navigator.geolocation.clearWatch(watch);
        setMessage('');
        const place = placeAt(coords);
        onSky((current) => ({ ...current, place }));
      },
      () => {
        navigator.geolocation.clearWatch(watch);
        failed();
      },
      { timeout: 10000, maximumAge: 900000, enableHighAccuracy: false },
    );
    signal.addEventListener('abort', () => navigator.geolocation.clearWatch(watch), { once: true });
  }
  async function search() {
    const signal = begin('Finding cities…');
    try {
      const results = await findCities(city.trim(), signal);
      if (signal.aborted) return;
      setMessage(results.length ? '' : 'No cities found.');
      setPlaces(results);
    } catch {
      if (!signal.aborted) setMessage('Could not search cities. Try again later.');
    }
  }
  return (
    <ModalFrame
      className="pw-modal"
      labelledBy={heading}
      onClose={close}
      footClassName="pw-foot"
      foot={
        <button type="button" className="btn sm primary" onClick={close} data-autofocus>
          Done
        </button>
      }
    >
      <h2 id={heading}>Light and weather</h2>
      <Segmented
        ariaLabel="Lighting"
        value={sky.light}
        options={[
          { id: 'auto', label: 'Auto' },
          { id: 'day', label: 'Day' },
          { id: 'night', label: 'Night' },
        ]}
        onChange={(light) => {
          if (light === 'auto' || light === 'day' || light === 'night') onSky({ ...sky, light });
        }}
      />
      <div className="pw-list sky-settings">
        <span>
          Auto uses local time from 6 am to 6 pm for daylight, or sunrise and sunset with weather.
        </span>
        <strong role="status">
          {sky.place && sky.place.label + ' · '}
          {status}
        </strong>
        <span>
          Weather sends your city search or approximate coordinates to{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Open-Meteo
          </a>
          . Weather refreshes every two hours while the map is visible. Your selection lasts until
          you leave Lookout.
        </span>
        <div className="sky-actions">
          <button type="button" ref={locateButton} className="btn sm line" onClick={locate}>
            Use my location
          </button>
          {sky.place && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                locateButton.current?.focus();
                begin('');
                onSky({ ...sky, place: null });
              }}
            >
              Turn off weather
            </button>
          )}
        </div>
        <form
          className="sky-actions"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <input
            className="inp"
            aria-label="City"
            placeholder="Or enter a city"
            value={city}
            maxLength={100}
            onChange={(e) => {
              begin('');
              setCity(e.target.value);
            }}
          />
          <button className="btn sm line" type="submit" disabled={city.trim().length < 2}>
            Search
          </button>
        </form>
        {message && <span role="status">{message}</span>}
        {places.map((place, i) => (
          <button
            key={i}
            className="btn sm ghost"
            type="button"
            onClick={() => {
              locateButton.current?.focus();
              begin('');
              onSky({ ...sky, place });
            }}
          >
            {place.label}
          </button>
        ))}
      </div>
    </ModalFrame>
  );
}

export function WeatherControls({
  sky,
  onSky,
  status,
  onOpenChange,
}: SkyProps & { status: string; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  function toggle(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
    if (!next) button.current?.focus();
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-btn sky-button"
        aria-label="Light and weather"
        title={'Light and weather · ' + status}
        onClick={() => toggle(true)}
      >
        <CloudIcon />
      </button>
      {open && <WeatherPanel sky={sky} onSky={onSky} status={status} close={() => toggle(false)} />}
    </>
  );
}
