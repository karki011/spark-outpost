import './camp-world.css';
import { useEffect, useMemo, useRef, useState, useId } from 'react';
import { shownChatTitle, type CampThreadRow } from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { ExpandIcon, ShrinkIcon } from '../../ui/icons.tsx';
import { WorldChat } from './WorldChat.tsx';
import { Keys } from '../../ui/Keys.tsx';
import { ModalFrame } from '../../ui/ModalFrame.tsx';
import { chatCountText } from '../all-threads-model.ts';
import { lodgesFor } from './atlas-model.ts';
import { createValley } from './valley.ts';
import { SoundControls } from './SoundControls.tsx';

import { WeatherControls, useWeather, type SkyProps } from './WeatherControls.tsx';
interface Props extends SkyProps {
  rows: CampThreadRow[];
  arrival: string | null;
  onOpenChat: (id: string) => void;
  onExit: () => void;
  onWorldChat: (id: string | null) => void;
}
const capacity = 5;
export default function CampWorld({
  sky,
  onSky,
  arrival,
  rows,
  onOpenChat,
  onExit,
  onWorldChat,
}: Props) {
  const layout = useRef<HTMLDivElement>(null);
  const [covered, setCovered] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const map = useRef<HTMLCanvasElement>(null);
  const valley = useRef<ReturnType<typeof createValley> | null>(null);
  const [chat, setChat] = useState<string | null>(null);
  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setCovered((entry?.contentRect.width ?? 0) <= 420),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [immersive, setImmersive] = useState(false);
  const [failed, setFailed] = useState(false);
  const [panel, setPanel] = useState<'map' | 'guide' | 'sound' | 'weather' | 'lodge' | null>(null);

  const [riding, setRiding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [near, setNear] = useState<number | null>(null);
  const [destination, setDestination] = useState(arrival);
  const [opened, setOpened] = useState<string | null>(null);
  const heading = useId();
  const landed = useRef(false);
  const camps = useMemo(() => lodgesFor(rows), [rows]);
  const start =
    Math.floor(
      Math.max(
        0,
        camps.findIndex((c) => c.id === destination),
      ) / capacity,
    ) * capacity;
  const counts = useMemo(
    () => camps.slice(start, start + capacity).map((c) => c.chats.length),
    [camps, start],
  );
  const lodge = near === null ? undefined : camps[start + near];
  const selected = camps.find((c) => c.id === opened);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !map.current || failed) return;
    function fail() {
      setFailed(true);
    }
    surface.addEventListener('webglcontextlost', fail);
    try {
      valley.current = createValley(surface, map.current, (index, walking) => {
        setNear(index);
        setMoving(walking);
      });
      surface.focus({ preventScroll: true });
    } catch {
      fail();
    }
    return () => {
      surface.removeEventListener('webglcontextlost', fail);
      valley.current?.dispose();
      valley.current = null;
      landed.current = false;
    };
  }, [failed]);

  useEffect(() => {
    const index = camps.findIndex((c) => c.id === arrival);
    if (index >= 0 && !landed.current && valley.current) {
      valley.current.travel(index % capacity);
      landed.current = true;
    }
  }, [arrival, camps]);
  const obscured = !!chat && covered;
  const { night, status, effect, paused } = useWeather(sky, obscured || failed);
  useEffect(() => {
    valley.current?.update(counts, night, riding, panel !== null || paused);
  }, [counts, night, riding, panel, paused]);
  if (failed)
    return (
      <div role="status" className="at-empty">
        The 3D view needs WebGL.{' '}
        <button type="button" className="btn sm line" onClick={onExit}>
          Return to chats
        </button>
      </div>
    );
  function closeChat() {
    setChat(null);
    requestAnimationFrame(() => canvas.current?.focus({ preventScroll: true }));
  }
  function focus() {
    canvas.current?.focus({ preventScroll: true });
  }
  function close() {
    setPanel(null);
    focus();
  }
  function visit() {
    if (lodge) {
      setOpened(lodge.id);
      setPanel('lodge');
    }
  }
  function ride() {
    setRiding((v) => !v);
    focus();
  }
  return (
    <div ref={layout} className="pw-layout" data-immersive={immersive}>
      <section
        className="pinewater"
        data-paused={paused}
        inert={obscured}
        aria-label="Pinewater Valley"
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || panel || e.defaultPrevented || e.repeat) return;
          if (chat) setChat(null);
          else if (immersive) setImmersive(false);
          else return;
          e.preventDefault();
          focus();
        }}
      >
        <canvas
          className="pw-world"
          ref={canvas}
          tabIndex={0}
          aria-label="Explore with arrow keys. M opens camps, H toggles riding, E enters a nearby lodge."
          onKeyDown={(e) => {
            if (e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
            switch (e.key.toLowerCase()) {
              case 'm':
                setPanel('map');
                break;
              case 'h':
                ride();
                break;
              case 'e':
                visit();
                break;
            }
          }}
        />
        <div className="sky-effect" data-weather={effect} aria-hidden="true" />
        <div className="pw-hud">
          <div className="pw-sign">
            <strong>{lodge?.name ?? 'Pinewater Valley'}</strong>
            <span>
              {!rows.length
                ? 'No matching chats'
                : lodge
                  ? chatCountText(lodge.chats.length)
                  : camps.length +
                    ' ' +
                    (camps.length === 1 ? 'camp' : 'camps') +
                    ' · ' +
                    chatCountText(rows.length)}
            </span>
          </div>
          <button
            type="button"
            className="pw-mini"
            aria-label="Travel to a camp"
            onClick={() => setPanel('map')}
          >
            <canvas width="240" height="240" ref={map} />
          </button>
          {lodge && (
            <div className="pw-enter">
              <button type="button" className="btn xs ghost" aria-keyshortcuts="E" onClick={visit}>
                View chats <Keys keys={['E']} className="key-hint" />
              </button>
            </div>
          )}
          <div className="pw-bar">
            <div className="pw-tools">
              <button type="button" className="btn sm ghost" onClick={() => setPanel('map')}>
                Map
              </button>
              <button type="button" className="btn sm ghost" aria-pressed={riding} onClick={ride}>
                {riding ? 'Dismount' : 'Ride'}
              </button>
            </div>
            <span className="pw-tools pw-hint">
              Arrows to move · Drag to orbit · Scroll to zoom
            </span>
            <div className="pw-tools">
              <SoundControls
                active={!obscured && (!panel || panel === 'sound')}
                open={panel === 'sound'}
                onOpenChange={(v) => (v ? setPanel('sound') : close())}
                riding={riding}
                moving={moving}
                lodge={lodge ? near : null}
              />
              <WeatherControls
                sky={sky}
                onSky={onSky}
                status={status}
                onOpenChange={(v) => setPanel(v ? 'weather' : null)}
              />
              <button type="button" className="btn sm ghost" onClick={() => setPanel('guide')}>
                Guide
              </button>
              <button
                type="button"
                className="icon-btn"
                title={immersive ? 'Exit immersive view' : 'Immersive view'}
                aria-label={immersive ? 'Exit immersive view' : 'Immersive view'}
                onClick={() => {
                  setImmersive(!immersive);
                  focus();
                }}
              >
                {immersive ? <ShrinkIcon /> : <ExpandIcon />}
              </button>
            </div>
          </div>
        </div>
        {panel && panel !== 'sound' && panel !== 'weather' && (
          <ModalFrame
            className="pw-modal"
            labelledBy={heading}
            onClose={close}
            footClassName="pw-foot"
            foot={
              <button type="button" className="btn sm line" data-autofocus onClick={close}>
                Close
              </button>
            }
          >
            <h2 id={heading}>
              {panel === 'map'
                ? 'Travel to a camp'
                : panel === 'guide'
                  ? 'Exploring Pinewater'
                  : (selected?.name ?? 'Camp unavailable')}
            </h2>
            <div className="pw-list">
              {panel === 'map' &&
                camps.map((camp, i) => (
                  <button
                    key={camp.id}
                    type="button"
                    className="btn ghost pw-row"
                    onClick={() => {
                      setDestination(camp.id);
                      valley.current?.travel(i % capacity);
                      close();
                    }}
                  >
                    <span>{camp.name}</span>
                    <small>{chatCountText(camp.chats.length)}</small>
                    {camp.chats.some((row) => row.status === 'needs_you') && (
                      <ThreadStatusWord status="needs_you" />
                    )}
                    <span aria-hidden="true">→</span>
                  </button>
                ))}
              {panel === 'lodge' &&
                (selected ? (
                  selected.chats.map((row) => (
                    <button
                      type="button"
                      className="btn ghost pw-row"
                      key={row.id}
                      onClick={() => {
                        setPanel(null);
                        setChat(row.id);
                      }}
                    >
                      <span>{shownChatTitle(row.title)}</span>
                      <ThreadStatusWord status={row.status} staticWorking />
                    </button>
                  ))
                ) : (
                  <p>No matching chats remain.</p>
                ))}
              {panel === 'guide' && (
                <>
                  <p>
                    Immersive view hides navigation. Open a chat beside the valley and close it to
                    return to the same spot.
                  </p>
                  <p>
                    Choose a camp on the map or walk up to a lodge. Press E to see its chats. Each
                    lodge shows up to three residents. The map lists every camp with matching chats,
                    five per valley.
                  </p>
                  <p>
                    Move with arrows or WASD. Press H to ride and hold Shift to go faster. Drag to
                    look around or turn with Q and R. Press M for the map.
                  </p>
                  <p>On a touchscreen, drag on the left to move and on the right to look around.</p>
                </>
              )}
            </div>
          </ModalFrame>
        )}
      </section>
      {chat && (
        <WorldChat
          key={chat}
          id={chat}
          onWorldChat={onWorldChat}
          onSelect={setChat}
          onClose={closeChat}
          onOpenChat={onOpenChat}
        />
      )}
    </div>
  );
}
