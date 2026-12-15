import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { ModalFrame } from '../../ui/ModalFrame.tsx';
import { Segmented } from '../../ui/Segmented.tsx';
import { SlidersIcon, SoundIcon } from '../../ui/icons.tsx';
import { useMapHidden } from './use-map-hidden.ts';
import { levels, readMix, saveMix, valleySound, type Mix } from './sound.ts';
import './sound.css';

interface SoundProps {
  active: boolean;
  lodge: number | null;
  moving: boolean;
  riding: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SoundControls({ active, lodge, moving, riding, open, onOpenChange }: SoundProps) {
  const hidden = useMapHidden();
  const sound = useRef<ReturnType<typeof valleySound> | null>(null);
  const lastLodge = useRef(lodge);
  const trigger = useRef<HTMLButtonElement>(null);
  const [mix, setMix] = useState(readMix);
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const audible = active && !hidden && enabled;
  const walking = audible && !open && moving && !!mix.world && !!mix.master;
  const greetings = audible && !open && mix.greetings && !!mix.voice && !!mix.master;

  useEffect(
    () => () => {
      sound.current?.dispose();
      sound.current = null;
    },
    [],
  );

  useEffect(() => {
    sound.current?.update(mix, audible);
  }, [mix, audible]);

  useEffect(() => {
    if (greetings && lodge !== null && lodge !== lastLodge.current) sound.current?.greet();
    lastLodge.current = lodge;
  }, [lodge, greetings]);

  useEffect(() => {
    if (!walking) return;
    const step = () => sound.current?.step(riding);
    step();
    const id = window.setInterval(step, riding ? 315 : 400);
    return () => window.clearInterval(id);
  }, [walking, riding]);

  function unavailable() {
    sound.current?.dispose();
    sound.current = null;
    setFailed(true);
    setEnabled(false);
  }

  function enable() {
    try {
      sound.current ??= valleySound(unavailable);
      sound.current.update(mix, active && !hidden);
      setEnabled(true);
      setFailed(false);
    } catch {
      unavailable();
    }
  }

  function change(next: Mix) {
    setMix(next);
    saveMix(next);
  }

  function close() {
    onOpenChange(false);
    trigger.current?.focus();
  }

  return (
    <>
      <Button
        small
        tone={enabled ? 'soft' : 'ghost'}
        aria-label="Valley sound"
        aria-pressed={enabled}
        title={enabled ? 'Mute valley' : 'Enable valley sound'}
        onClick={() => (enabled ? setEnabled(false) : enable())}
      >
        <SoundIcon on={enabled} />
      </Button>
      <Button
        ref={trigger}
        small
        tone="ghost"
        aria-label="Sound mix"
        aria-haspopup="dialog"
        title="Sound mix"
        onClick={() => onOpenChange(true)}
      >
        <SlidersIcon />
      </Button>
      {failed && !open && <span role="alert">Sound unavailable</span>}
      {open && active && (
        <ModalFrame
          className="pinewater-mixer"
          labelledBy="pinewater-mix-title"
          onClose={close}
          failure={failed ? 'Sound unavailable. Try again.' : null}
          footClassName="pinewater-mixer-footer"
          foot={
            <>
              <Button
                small
                tone="line"
                disabled={!mix.master || !mix.voice}
                onClick={() => {
                  if (!enabled) enable();
                  sound.current?.greet(true);
                }}
              >
                Preview voice
              </Button>
              <Button small tone="primary" onClick={close}>
                Done
              </Button>
            </>
          }
        >
          <h2 id="pinewater-mix-title">Valley sound</h2>
          {(Object.keys(levels) as (keyof typeof levels)[]).map((k) => (
            <label key={k} className="pinewater-level">
              {levels[k]}
              <input
                data-autofocus={k === 'master' ? '' : undefined}
                type="range"
                aria-label={levels[k]}
                aria-valuetext={mix[k] + '%'}
                value={mix[k]}
                onChange={(e) => change({ ...mix, [k]: e.currentTarget.valueAsNumber })}
              />
              <output>{mix[k]}%</output>
            </label>
          ))}
          <Segmented
            ariaLabel="Lodge greetings"
            value={mix.greetings ? 'on' : 'off'}
            options={[
              { id: 'off', label: 'No greetings' },
              { id: 'on', label: 'Greet on arrival' },
            ]}
            onChange={(v) => change({ ...mix, greetings: v === 'on' })}
          />
          <p>
            {enabled ? 'Sound pauses when you leave the valley.' : 'Preview turns on valley sound.'}
          </p>
        </ModalFrame>
      )}
    </>
  );
}
