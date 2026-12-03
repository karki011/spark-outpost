import { useEffect, useRef, useState } from 'react';

const TICK_MS = 60_000;

export function msToNextMinute(now: number): number {
  return TICK_MS - (now % TICK_MS);
}

export function useMinuteClock(running = true): number {
  const [now, setNow] = useState(Date.now);
  const paused = useRef(false);
  useEffect(() => {
    if (!running) {
      paused.current = true;
      return;
    }
    if (paused.current) {
      paused.current = false;
      setNow(Date.now());
    }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setNow(Date.now());
        schedule();
      }, msToNextMinute(Date.now()));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [running]);
  return now;
}
