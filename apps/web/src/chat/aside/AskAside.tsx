import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  asideAnswerSchema,
  isGatedProvider,
  providerName,
  type AsideRequest,
  type ConversationDetail,
} from '@spark-outpost/contracts';
import { request } from '../../api/client.ts';
import { MAC } from '../../ui/shortcuts.ts';
import { ChatPlusIcon, XIcon } from '../../ui/icons.tsx';
import { usePaneFocused } from '../split/chat-pane.ts';
import type { QuotesState } from '../quotes/use-quotes.ts';
import { AsideResize } from './AsideResize.tsx';
import './aside.css';

export interface AsideSource {
  detail: ConversationDetail;
  quotes: QuotesState;
}

export function useAside(source: AsideSource | undefined) {
  const [open, setOpen] = useState<string | null>(null);
  const id = source?.detail.conversation.id ?? null;
  const focused = usePaneFocused();
  const provider = source?.detail.messages.length ? source.detail.settings.provider : null;
  const enabled = !!source && isGatedProvider(provider);
  useLayoutEffect(() => {
    if (!enabled || !focused) return;
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.shiftKey ||
        e.altKey ||
        e.key !== ';' ||
        !(MAC ? e.metaKey : e.ctrlKey) ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      e.preventDefault();
      setOpen(id);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [focused, enabled, id]);
  if (!source || !isGatedProvider(provider)) return null;
  return {
    item: {
      label: 'Ask aside',
      icon: <ChatPlusIcon />,
      keys: [MAC ? '⌘' : 'Ctrl', ';'],
      ariaKeys: MAC ? 'Meta+;' : 'Control+;',
      onSelect: () => setOpen(id),
    },
    panel:
      open === id ? (
        <Aside
          key={source.detail.conversation.id + provider}
          source={source}
          provider={provider}
          close={() => {
            setOpen(null);
            source.quotes.requestFocus();
          }}
        />
      ) : null,
  };
}

function Aside({
  source,
  provider,
  close,
}: {
  source: AsideSource;
  provider: AsideRequest['provider'];
  close: () => void;
}) {
  const [context] = useState(() =>
    source.detail.messages
      .slice(-8)
      .map(({ role, content }) => ({ role, content: content.slice(-4000) })),
  );
  const [history, setHistory] = useState<AsideRequest['history']>([]);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    return () => {
      current.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, pending, error]);
  async function ask() {
    if (!question.trim() || current.current) return;
    const controller = new AbortController();
    box.current?.focus();
    current.current = controller;
    setError('');
    setPending(true);
    try {
      const { text } = await request(asideAnswerSchema, '/composer/aside', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          provider,
          context,
          history: history.slice(-6).map((m) => ({ ...m, content: m.content.slice(-4000) })),
          question,
        }),
      });
      if (controller.signal.aborted) return;
      setHistory([
        ...history,
        { role: 'user', content: question },
        { role: 'assistant', content: text },
      ]);
      setQuestion('');
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not get an answer.');
    } finally {
      current.current = null;
      setPending(false);
    }
  }
  return (
    <section
      ref={panel}
      role="dialog"
      aria-label="Ask aside"
      className="ask-aside"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="aside-line">
        <strong>Ask aside</strong>
        <span>{providerName(provider)} · Read only</span>
        <button className="btn ghost xs" aria-label="Close side chat" onClick={close}>
          <XIcon />
        </button>
      </div>
      <div className="aside-log" ref={log} role="log">
        <p className="aside-hint">
          Uses recent messages from when you opened this panel. Closing clears this exchange.
        </p>
        {history.map((message, i) => (
          <div className={'aside-' + message.role} key={i}>
            <p>{message.content}</p>
            {message.role === 'assistant' && (
              <button
                className="btn ghost xs"
                onClick={() => {
                  source.quotes.add({
                    kind: 'quote',
                    messageId: null,
                    anchor: null,
                    text: message.content,
                    note: '',
                    where: 'Ask aside',
                  });
                  close();
                }}
              >
                Add to draft
              </button>
            )}
          </div>
        ))}
        {pending && <p role="status">Answering…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <textarea
          ref={box}
          aria-label="Side question"
          rows={3}
          placeholder="Ask about this chat…"
          maxLength={2000}
          value={question}
          readOnly={pending}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask();
            }
          }}
        />
        {pending ? (
          <button
            key="stop"
            type="button"
            className="btn ghost sm"
            onClick={() => {
              box.current?.focus();
              current.current?.abort();
            }}
          >
            Stop
          </button>
        ) : (
          <button key="ask" className="btn primary sm" disabled={!question.trim()}>
            Ask
          </button>
        )}
      </form>
      <AsideResize panel={panel} />
    </section>
  );
}
