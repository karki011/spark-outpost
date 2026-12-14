import { useEffect, useState } from 'react';

type Wake = () => void;

const waiting: Wake[] = [];
let frame: number | null = null;

function wakeNext(): void {
  frame = null;
  waiting.shift()?.();
  if (waiting.length > 0) frame = requestAnimationFrame(wakeNext);
}

function wakeInTurn(wake: Wake): () => void {
  waiting.push(wake);
  frame ??= requestAnimationFrame(wakeNext);
  return () => {
    const at = waiting.indexOf(wake);
    if (at !== -1) waiting.splice(at, 1);
  };
}

export function useFaceAwake(): boolean {
  const [awake, setAwake] = useState(false);
  useEffect(() => wakeInTurn(() => setAwake(true)), []);
  return awake;
}
