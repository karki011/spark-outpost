import { continuePilot, rememberPilot, followUpTranscript } from './pilot-context.ts';
import { isScreenRequest } from './screen-intent.ts';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  ConversationSummary,
  Project,
  TicketSourceId,
  VoiceEvent,
} from '@spark-outpost/contracts';
import { ticketsFlowFrom } from '@spark-outpost/contracts';
import { projectKeys, projectsApi } from '../api/projects.ts';
import type { Panel } from '../island/island-model.ts';
import { ticketKeys, ticketsApi } from '../tickets/tickets-api.ts';
import { useTicketInbox } from '../tickets/use-ticket-inbox.ts';
import { lookedUpAnswer, ticketStatusAnswer, type InstantAnswer } from './answers.ts';
import {
  matchCommand,
  matchConfirmation,
  speechHint,
  type Confirmation,
  resolveTicketSource,
  type TicketRef,
  type SpeechLists,
} from './commands.ts';
import { choicesFor, targetChoice, pickedIndex } from './speech-choices.ts';
import { desktopSpeech, useSpeechEvents, useSpeechStatus } from './speech-bridge.ts';
import {
  IDLE,
  nextPurpose,
  speechReducer,
  type SpeechResult,
  type SpeechState,
} from './speech-machine.ts';
import { pilotCorrection, pilotInstruction, usePilot, wakeTranscript } from './use-pilot.ts';
import type { SpeechSeed, SpeechSeeds } from './speech-seed.tsx';

const CHAT_LIMIT = 200;
const PROJECTS_WAIT_MS = 500;

export interface SpeechIslandOptions {
  chatsLoaded: boolean;
  chats: readonly ConversationSummary[];
  projects: readonly Project[];
  panel: Panel | null;
  openPanel(panel: Panel, by?: 'screen'): void;
  replyTo(chat: ConversationSummary): void;
  openChat(id: string): void;
  compact(): void;
  pilotBusy(): void;
}

export type ScreenChoice = { label: string; detail: string | null };

export interface SpeechScreenModel {
  state: SpeechState;
  shown: SpeechResult | null;
  choices: ScreenChoice[];
  selected: number;
  onSelect(index: number): void;
  onConfirm(index?: number): void;
  onStop(): void;
  onOpenSettings(): void;
  keepsPanel: boolean;
}

function projectRefs(projects: readonly Project[]): SpeechLists['projects'] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    folder: project.rootPath,
  }));
}

function useLists(
  chats: readonly ConversationSummary[],
  projects: readonly Project[],
): SpeechLists & { sourcesPending: boolean } {
  const { connected, connections, inbox } = useTicketInbox();
  const tickets = connected ? inbox.data?.tickets : undefined;
  const sources = connections.data?.connections;
  return useMemo(
    () => ({
      sourcesPending: connections.isPending,
      projects: projectRefs(projects),
      chats: chats
        .filter((chat) => !chat.archivedAt)
        .slice(0, CHAT_LIMIT)
        .map((chat) => ({ id: chat.id, title: chat.title })),
      tickets: (tickets ?? []).map((ticket) => ({
        source: ticket.source,
        key: ticket.key,
        title: ticket.title,
      })),
      sources: (sources ?? []).filter(ticketsFlowFrom).map((entry) => entry.source),
    }),
    [chats, projects, tickets, sources, connections.isPending],
  );
}

export function useSpeechIsland(options: SpeechIslandOptions) {
  const speech = desktopSpeech();
  const status = useSpeechStatus();
  const queryClient = useQueryClient();
  const lists = useLists(options.chats, options.projects);
  const [state, dispatch] = useReducer(speechReducer, IDLE);
  const [finished, setFinished] = useState<number | null>(null);
  const [seed, setSeed] = useState<SpeechSeed | null>(null);
  const recentPilot = useRef<ReturnType<typeof rememberPilot>>(null);
  const pilotRequest = seed?.kind === 'pilot' ? seed.request : null;
  const jev = status?.settings.enabled && status.settings.jevRouting;
  const pilot = usePilot(pilotRequest, options.compact, !!jev);
  useEffect(() => {
    if (
      !pilot.replacing &&
      !pilot.draft &&
      (pilot.stopping ||
        pilot.status === 'cancelled' ||
        pilot.status === 'failed' ||
        pilot.status === 'outcome_unknown')
    )
      recentPilot.current = null;
  }, [pilot.replacing, pilot.draft, pilot.stopping, pilot.status]);
  const [handed, setHanded] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState({ id: 0, count: 0 });
  const [selected, setSelected] = useState(0);
  const [panelSeen, setPanelSeen] = useState(options.panel);
  if (panelSeen !== options.panel) {
    setPanelSeen(options.panel);
    if (options.panel === null && !state.listen) {
      dispatch({ type: 'close' });
      setSeed(null);
      setHanded(null);
    }
  }
  const starts = useRef(0);
  const escapedStart = useRef(0);
  const freshProjects = useRef<Promise<SpeechLists['projects'] | null>>(Promise.resolve(null));
  const latest = useRef({ state, options, lists, seed, handed, selected, status });
  useEffect(() => {
    latest.current = { state, options, lists, seed, handed, selected, status };
  });

  const speak = (text: string) => {
    if (speech && latest.current.status?.settings.speakAnswers) void speech.speak(text);
  };

  const resolve = (ticket: TicketRef) =>
    resolveTicketSource(ticket, latest.current.lists.sources, async (source, key) => {
      await queryClient.fetchQuery({
        queryKey: ticketKeys.view(source as TicketSourceId, key),
        queryFn: () => ticketsApi.view(source as TicketSourceId, key),
      });
      return true;
    });

  const hand = (next: SpeechSeed) => {
    setSeed(next);
    setHanded(next.id);
  };

  const answerTicket = async (ticket: TicketRef): Promise<InstantAnswer> => {
    const ref = await resolve(ticket);
    if (ref.source === null)
      return { text: `${ref.key} isn’t in a connected ticket tracker.`, chats: [] };
    const cached = queryClient
      .getQueryData<{ tickets: { key: string }[] }>(ticketKeys.inbox)
      ?.tickets.find((ticket) => ticket.key === ref.key);
    if (cached) return ticketStatusAnswer(cached as Parameters<typeof ticketStatusAnswer>[0]);
    try {
      const source = ref.source as TicketSourceId;
      const view = await queryClient.fetchQuery({
        queryKey: ticketKeys.view(source, ref.key),
        queryFn: () => ticketsApi.view(source, ref.key),
      });
      return lookedUpAnswer(ref, view.ticket.title, view.ticket.statusName);
    } catch {
      return { text: `Spark couldn’t find ${ref.key}.`, chats: [] };
    }
  };

  const act = async (result: SpeechResult, index: number | null, handsFree?: boolean) => {
    const { command } = result;
    const { openPanel, replyTo, openChat } = latest.current.options;
    const request = pilotInstruction(result.transcript);
    const content =
      request === null ? null : continuePilot(request, recentPilot.current, Date.now());
    if (content !== null) {
      recentPilot.current = rememberPilot(content, Date.now());
      hand({ kind: 'pilot', id: result.id, request: { id: crypto.randomUUID(), content } });
      openPanel('ask');
      return;
    }
    if (
      latest.current.status?.settings.screenAware &&
      isScreenRequest(command, result.transcript)
    ) {
      hand({ kind: 'ask', screen: true, id: result.id, question: result.transcript, answer: null });
      openPanel('ask', 'screen');
      return;
    }
    switch (command.intent) {
      case 'start_chat': {
        const project =
          index === null ? command.project.picked : command.project.choices[index]?.value;
        if (!project) return;
        hand({
          kind: 'quick',
          id: result.id,
          text: command.task,
          projectId: project.id,
          ticket: command.ticket ? await resolve(command.ticket) : null,
        });
        openPanel('quick');
        return;
      }
      case 'reply': {
        const chat = index === null ? command.chat.picked : command.chat.choices[index]?.value;
        if (!chat) return;
        hand({ kind: 'reply', id: result.id, chatId: chat.id, text: command.text });
        const summary = latest.current.options.chats.find((each) => each.id === chat.id);
        if (summary) replyTo(summary);
        else openChat(chat.id);
        return;
      }
      case 'open': {
        if (index === null) {
          openPanel('ask');
          const found = command.target.picked;
          if (found) speak(`Found ${targetChoice(found).label}. Open it?`);
          return;
        }
        const target = command.target.choices[index]?.value;
        if (!target) return;
        dispatch({ type: 'close' });
        if (target.kind === 'chat') return openChat(target.chat.id);
        const known = latest.current.lists.tickets.find(
          (ticket) => ticket.key === target.ticket.key,
        );
        const answer = await answerTicket({ ...target.ticket, known: Boolean(known) });
        hand({ kind: 'ask', id: result.id, question: `Open ${target.ticket.key}`, answer });
        openPanel('ask');
        return;
      }
      case 'none':
        hand({
          kind: 'ask',
          id: result.id,
          question: command.text,
          answer: null,
          ...(handsFree !== undefined && { handsFree }),
        });
        openPanel('ask');
    }
  };

  const confirm = (answer: Confirmation) => {
    const { state: now, handed: given, seed: current, selected: chosen } = latest.current;
    const result = now.result;
    if (!result) return;
    if (answer.answer === 'no') {
      recentPilot.current = null;
      dispatch({ type: 'close' });
      setSeed(null);
      return;
    }
    if (given === result.id) {
      const answered = current?.kind === 'ask' && current.answer !== null;
      if (current?.kind === 'pilot' || (current?.kind === 'ask' && current.screen)) return;
      if (answer.answer === 'yes' && current?.id === result.id && !answered)
        setConfirmed((last) => ({ id: result.id, count: last.count + 1 }));
      return;
    }
    const index = answer.answer === 'pick' ? answer.index : chosen;
    void act(result, index);
  };

  const heard = async (event: Extract<VoiceEvent, { kind: 'final' }>) => {
    const listen = latest.current.state.listen;
    if (!listen || listen.id !== event.id) return;
    const text = event.text.trim();
    const answer = listen.purpose === 'confirm' && text ? matchConfirmation(text) : null;
    if (answer || (listen.purpose === 'confirm' && !text)) {
      dispatch({ type: 'heard', id: event.id, text, command: null });
      if (answer) confirm(answer);
      return;
    }
    const projects = await freshProjects.current;
    const cold = !latest.current.options.chatsLoaded || latest.current.lists.sourcesPending;
    const initial = cold && text && matchCommand(text, latest.current.lists);
    const pending = () => {
      if (!initial) return false;
      if (initial.intent === 'open' && initial.target.picked?.kind === 'ticket')
        return latest.current.lists.sourcesPending;
      if (initial.intent === 'reply' || initial.intent === 'open')
        return !latest.current.options.chatsLoaded;
      return (
        initial.intent === 'start_chat' && initial.ticket && latest.current.lists.sourcesPending
      );
    };
    const deadline = performance.now() + 3000;
    while (pending() && performance.now() < deadline) {
      if (latest.current.state.listen?.id !== event.id) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const { state: now, lists } = latest.current;
    if (now.listen?.id !== event.id) return;
    const names = projects ? { ...lists, projects } : lists;
    const command = text ? matchCommand(text, names) : null;
    dispatch({ type: 'heard', id: event.id, text, command });
    if (!command) {
      speak('Didn’t catch that.');
      return;
    }
    const result = { id: now.results + 1, transcript: text, command };
    setSelected(pickedIndex(command));
    void act(result, null);
  };

  const refreshProjects = async (): Promise<SpeechLists['projects'] | null> => {
    const fresh = queryClient
      .fetchQuery({
        queryKey: projectKeys.all,
        queryFn: projectsApi.list,
        staleTime: 0,
        retry: false,
      })
      .catch(() => null);
    const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PROJECTS_WAIT_MS));
    const projects = await Promise.race([fresh, late]);
    return projects ? projectRefs(projects) : null;
  };

  const begin = async (file?: string, holdId?: string) => {
    const { state: now, lists: names, options: opts } = latest.current;
    if (!speech || now.listen || pilot.active) return;
    const purpose = nextPurpose(now);
    starts.current += 1;
    const start = starts.current;
    dispatch({ type: 'start', purpose });
    if (purpose === 'command') {
      setSeed(null);
      setHanded(null);
      freshProjects.current = refreshProjects();
    }
    if (opts.panel === null || purpose === 'command')
      opts.openPanel(
        opts.panel ?? 'ask',
        latest.current.status?.settings.screenAware && purpose === 'command' ? 'screen' : undefined,
      );
    const hint = speechHint(names);
    const answer = await (holdId
      ? speech.listen(purpose, hint, file, holdId)
      : file
        ? speech.listen(purpose, hint, file)
        : speech.listen(purpose, hint));
    if (escapedStart.current === start) {
      if (answer.ok) void speech.cancel(answer.id);
      return;
    }
    if (!answer.ok && holdId && answer.error === 'invalid') {
      dispatch({ type: 'escape' });
      return;
    }
    dispatch(
      answer.ok ? { type: 'started', id: answer.id } : { type: 'refused', error: answer.error },
    );
  };

  useSpeechEvents((event) => {
    switch (event.kind) {
      case 'glow':
        document.documentElement.toggleAttribute('data-wake', event.active);
        return;
      case 'wakeStop':
        recentPilot.current = null;
        if (pilot.active) pilot.stop();
        if ((!pilot.active || pilot.replacing) && latest.current.seed?.kind === 'pilot') {
          dispatch({ type: 'close' });
          setSeed(null);
        }
        return;
      case 'wake': {
        const { state: now, lists: current } = latest.current;
        if (event.meetingId || now.listen || !event.text.trim()) return;
        if (event.conversation) {
          if (pilot.active || pilot.draft) return latest.current.options.pilotBusy();
          const transcript = event.text.trim();
          const id = now.results + 1;
          dispatch({
            type: 'wake',
            result: { id, transcript, command: { intent: 'none', text: transcript } },
          });
          hand({ kind: 'ask', id, question: transcript, answer: null, handsFree: event.handsFree });
          return latest.current.options.openPanel('ask');
        }
        let transcript = wakeTranscript(event.text);
        if (!pilot.active && !pilot.draft && recentPilot.current)
          transcript = followUpTranscript(event.text, transcript, recentPilot);
        if (pilot.active || pilot.draft) {
          const content = pilotCorrection(event.text);
          if (content === null) return latest.current.options.pilotBusy();
          if (pilot.active) pilot.stop();
          if (!content) {
            recentPilot.current = null;
            dispatch({ type: 'close' });
            setSeed(null);
            return;
          }
          transcript = `Pilot mode, ${content}`;
        }
        const command = matchCommand(transcript, current);
        if (!latest.current.options.panel) latest.current.options.openPanel('ask');
        const result = { id: now.results + 1, transcript, command };
        dispatch({ type: 'wake', result });
        setSelected(pickedIndex(command));
        return void act(result, null, event.handsFree);
      }
      case 'press':
        return void begin(event.file, event.holdId);
      case 'level':
        return dispatch({ type: 'level', id: event.id, level: event.level });
      case 'speech':
        return dispatch({ type: 'speech', id: event.id });
      case 'partial':
        return dispatch({ type: 'partial', id: event.id, text: event.text });
      case 'final':
        return void heard(event);
      case 'cancelled':
        return dispatch({ type: 'cancelled', id: event.id });
      case 'error':
        return dispatch({ type: 'failed', id: event.id, error: event.error });
      default:
        return undefined;
    }
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !speech) return;
      const { state: now } = latest.current;
      void speech.hush();
      if (!now.listen) return;
      if (now.listen.id) void speech.cancel(now.listen.id);
      else escapedStart.current = starts.current;
      dispatch({ type: 'escape' });
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [speech]);

  const shown = state.result && state.result.id !== handed ? state.result : null;
  const screenNeeded = state.listen !== null || state.notice !== null || shown !== null;
  const screen: SpeechScreenModel | null = screenNeeded
    ? {
        state,
        shown,
        choices: shown ? choicesFor(shown.command) : [],
        selected,
        onSelect: setSelected,
        onConfirm: (index) =>
          confirm(index === undefined ? { answer: 'yes' } : { answer: 'pick', index }),
        onStop: () => {
          if (!state.listen?.id || !speech) return;
          void speech.stop(state.listen.id);
          dispatch({ type: 'stopping' });
        },
        onOpenSettings: () => void speech?.openSettings('microphone'),
        keepsPanel: state.listen?.purpose === 'confirm' && shown === null,
      }
    : null;

  const seeds: SpeechSeeds = {
    seed,
    pilot,
    confirmed,
    focusAsk: () => {
      dispatch({ type: 'close' });
      setSeed(null);
      latest.current.options.openPanel('ask');
    },
    speakAnswers: Boolean(status?.settings.speakAnswers),
    onPlaybackEnd: setFinished,
  };

  return {
    screen,
    pilot,
    seeds,
    active: screenNeeded || (seed !== null && finished !== seed.id),
    voiceOpener:
      seed?.kind === 'ask' && seed.screen
        ? ('screen' as const)
        : seed?.kind === 'ask' && seed.handsFree
          ? ('answer' as const)
          : ('user' as const),
  };
}
