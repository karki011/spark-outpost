import './camp-world.css';
import './atlas.css';
import { useMemo, useRef, useState, useLayoutEffect, useId } from 'react';
import {
  threadStartedBy,
  shownChatTitle,
  THREAD_STATUS_WORDS,
  type CampThreadRow,
} from '@spark-outpost/contracts';
import { useProjects } from '../../chat/project/use-chat-repos.ts';
import { ChatFace } from '../../brand/ChatFace.tsx';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { PlusIcon, MinusIcon } from '../../ui/icons.tsx';
import { ModalFrame } from '../../ui/ModalFrame.tsx';
import { chatCountText } from '../all-threads-model.ts';
import { WorldChat } from './WorldChat.tsx';
import { paintAtlas } from './atlas-drawing.ts';
import { atlasLayout, lodgesFor, type Lodge } from './atlas-model.ts';
import { useAtlasCamera } from './use-atlas-camera.ts';

import { WeatherControls, useWeather, type SkyProps } from './WeatherControls.tsx';
interface Props extends SkyProps {
  rows: CampThreadRow[];
  filtered: boolean;
  onWorldChat: (id: string | null) => void;
  onOpenChat: (id: string) => void;
  onEnter: (camp: string) => void;
}
function crewText(row: CampThreadRow) {
  const n = row.workingSubagents;
  return n ? ' · ' + n + (n === 1 ? ' subagent' : ' subagents') + ' working' : '';
}
function ChatList({
  camp,
  onChat,
  onEnter,
  onClose,
}: {
  camp: Lodge;
  onChat: (id: string) => void;
  onEnter: () => void;
  onClose: () => void;
}) {
  const title = useId();
  return (
    <ModalFrame
      labelledBy={title}
      className="pw-modal"
      onClose={onClose}
      footClassName="pw-foot atlas-foot"
      foot={
        <>
          <button type="button" className="btn sm line" onClick={onClose} data-autofocus>
            Close
          </button>
          {camp.chats.length > 0 && (
            <button type="button" className="btn sm primary" onClick={onEnter}>
              Enter camp
            </button>
          )}
        </>
      }
    >
      <h2 id={title}>{camp.name}</h2>
      <div className="pw-list">
        {!camp.chats.length && <p>No open chats in this camp.</p>}
        {camp.chats.map((row) => (
          <button
            type="button"
            key={row.id}
            className="btn ghost pw-row atlas-row"
            onClick={() => onChat(row.id)}
          >
            <span>
              {shownChatTitle(row.title)}
              {crewText(row)}
              {threadStartedBy(row) && <small> · {threadStartedBy(row)}</small>}
            </span>
            <ThreadStatusWord status={row.status} staticWorking />
          </button>
        ))}
      </div>
    </ModalFrame>
  );
}

export default function WorldMap({
  sky,
  onSky,
  rows,
  filtered,
  onWorldChat,
  onOpenChat,
  onEnter,
}: Props) {
  const [covered, setCovered] = useState(false);
  const projects = useProjects().data;
  const layout = useMemo(
    () => atlasLayout(lodgesFor(rows, filtered ? [] : projects), covered),
    [rows, filtered, projects, covered],
  );
  const { width, height, sites } = layout;
  const { viewport, layer, camera } = useAtlasCamera(width, height);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [chat, setChat] = useState<string | null>(null);
  const { night, status, effect, paused } = useWeather(sky, covered && !!chat);
  const [picked, pick] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const camp = sites.find((site) => site.id === picked);
  const matches = sites.filter(
    (site) =>
      site.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      site.chats.some((row) => row.title.toLowerCase().includes(search.trim().toLowerCase())),
  );
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setCovered(element.clientWidth <= 420));
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewport]);
  const painted = useRef('');
  useLayoutEffect(() => {
    if (paused) return;
    const key = JSON.stringify([layout.sites.map(({ x, y }) => [x, y]), layout.links]);
    if (canvas.current && painted.current !== key) {
      paintAtlas(canvas.current, layout);
      painted.current = key;
    }
  }, [layout, paused]);
  function close() {
    pick(null);
    viewport.current?.focus({ preventScroll: true });
  }
  function open(id: string) {
    pick(null);
    setChat(id);
  }
  return (
    <div className="pw-layout">
      <section
        data-night={night}
        data-paused={paused}
        className="atlas"
        aria-label="World map"
        inert={covered && !!chat}
      >
        <div
          className="atlas-frame"
          role="group"
          ref={viewport}
          tabIndex={0}
          aria-label="Move with arrow keys, zoom with plus and minus, Home to fit all camps"
          onKeyDown={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              event.target !== event.currentTarget
            )
              return;
            const control = camera.current;
            switch (event.key) {
              case 'ArrowRight':
                control?.pan(-70, 0);
                break;
              case 'ArrowLeft':
                control?.pan(70, 0);
                break;
              case 'ArrowUp':
                control?.pan(0, 70);
                break;
              case 'ArrowDown':
                control?.pan(0, -70);
                break;
              case 'Home':
                control?.fit();
                break;
              case '+':
              case '=':
                control?.scale(1.3);
                break;
              case '-':
                control?.scale(1 / 1.3);
                break;
              default:
                return;
            }
            event.preventDefault();
          }}
        >
          <div className="atlas-layer" ref={layer} style={{ width, height }}>
            <canvas ref={canvas} aria-hidden="true" />
            {sites.map((site) => {
              const needs = site.chats.filter((row) => row.status === 'needs_you').length;
              const working = site.chats.filter((row) => row.status === 'working').length;
              const allDone =
                site.chats.length > 0 && site.chats.every((row) => row.status === 'done');
              const limit = site.chats.length > 5 ? 4 : 5;
              return (
                <div
                  key={site.id}
                  className="atlas-site"
                  data-needs={needs > 0}
                  style={{ left: site.x, top: site.y }}
                  data-dim={search && !matches.includes(site) ? 'yes' : undefined}
                  onFocus={(e) => {
                    if (!e.target.matches(':focus-visible')) return;
                    const root = viewport.current?.getBoundingClientRect(),
                      box = e.target.getBoundingClientRect();
                    if (
                      root &&
                      (box.left < root.left ||
                        box.right > root.right ||
                        box.top < root.top + 48 ||
                        box.bottom > root.bottom - 48)
                    )
                      camera.current?.show(site.x, site.y);
                  }}
                >
                  <button
                    type="button"
                    className="atlas-lodge"
                    aria-label={'Explore ' + site.name}
                    title={'Explore ' + site.name}
                    onClick={() => pick(site.id)}
                  ></button>
                  <div className="atlas-caption">
                    <button
                      type="button"
                      className="btn sm atlas-name"
                      onClick={() => pick(site.id)}
                      title={site.name}
                    >
                      <strong>{site.name}</strong>
                      <span>{chatCountText(site.chats.length)}</span>
                      {allDone && <ThreadStatusWord status="done" />}
                    </button>
                    {(needs > 0 || working > 0) && (
                      <div className="atlas-status">
                        {needs > 0 && (
                          <span>
                            {needs} <ThreadStatusWord status="needs_you" />
                          </span>
                        )}
                        {working > 0 && (
                          <span>
                            {working} <ThreadStatusWord status="working" staticWorking />
                          </span>
                        )}
                      </div>
                    )}
                    <div className="atlas-crew">
                      {site.chats.slice(0, limit).map((row) => {
                        const title =
                          shownChatTitle(row.title) +
                          ' · ' +
                          THREAD_STATUS_WORDS[row.status] +
                          crewText(row);
                        return (
                          <button
                            type="button"
                            className="icon-btn atlas-face"
                            key={row.id}
                            aria-label={title}
                            title={title}
                            data-state={row.status}
                            onClick={() => open(row.id)}
                          >
                            <ChatFace
                              chatId={row.id}
                              size="row"
                              state={
                                paused || row.status === 'held' || row.status === 'ready_for_review'
                                  ? 'idle'
                                  : row.status
                              }
                            />
                            {row.workingSubagents && <span>+{row.workingSubagents}</span>}
                          </button>
                        );
                      })}
                      {site.chats.length > limit && (
                        <button
                          className="btn xs atlas-more"
                          type="button"
                          onClick={() => pick(site.id)}
                          aria-label={'All chats in ' + site.name}
                        >
                          +{site.chats.length - limit}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="sky-effect" data-weather={effect} aria-hidden="true" />
        <div className="atlas-hud">
          <WeatherControls sky={sky} onSky={onSky} status={status} />
          <div className="atlas-find">
            <input
              className="inp"
              type="search"
              placeholder="Find a camp or chat"
              aria-label="Find a camp or chat"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearch('');
              }}
            />
            {search.trim() && (
              <div className="atlas-results">
                {matches.map((site) => (
                  <button
                    type="button"
                    key={site.id}
                    className="btn sm ghost"
                    onClick={() => {
                      camera.current?.show(site.x, site.y);
                      pick(site.id);
                      setSearch('');
                    }}
                  >
                    {site.name}
                  </button>
                ))}
                {!matches.length && <span>No matches</span>}
              </div>
            )}
          </div>
          {!sites.length && <p className="pw-tools">No matching camps</p>}
          <div className="pw-tools atlas-zoom">
            <button
              className="icon-btn"
              type="button"
              aria-label="Zoom out"
              onClick={() => camera.current?.scale(1 / 1.3)}
            >
              <MinusIcon />
            </button>
            <button className="btn sm ghost" type="button" onClick={() => camera.current?.fit()}>
              Fit all
            </button>
            <button
              className="icon-btn"
              type="button"
              aria-label="Zoom in"
              onClick={() => camera.current?.scale(1.3)}
            >
              <PlusIcon />
            </button>
          </div>
        </div>
      </section>
      {camp && (
        <ChatList camp={camp} onClose={close} onChat={open} onEnter={() => onEnter(camp.id)} />
      )}
      {chat && (
        <WorldChat
          id={chat}
          key={chat}
          onSelect={setChat}
          onWorldChat={onWorldChat}
          onOpenChat={onOpenChat}
          onClose={() => {
            setChat(null);
            requestAnimationFrame(() => viewport.current?.focus({ preventScroll: true }));
          }}
        />
      )}
    </div>
  );
}
