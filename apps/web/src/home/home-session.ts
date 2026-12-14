const DRAFT_KEY = 'spark-outpost.home-ask-draft';
const BRIEF_KEY = 'spark-outpost.home-brief-open';
const TARGET_KEY = 'spark-outpost.home-target';
const DRAFT_MAX = 4_000;

export type HomeTarget = 'assistant' | 'chat';

interface HomeSession {
  draft: string;
  target: HomeTarget;
  scrollTop: number;
  focused: boolean;
  caret: number | null;
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return;
  }
}

const session: HomeSession = {
  draft: (stored(DRAFT_KEY) ?? '').slice(0, DRAFT_MAX),
  target: stored(TARGET_KEY) === 'chat' ? 'chat' : 'assistant',
  scrollTop: 0,
  focused: false,
  caret: null,
};

export function homeSession(): HomeSession {
  return session;
}

export function rememberHomeDraft(text: string): void {
  session.draft = text;
  store(DRAFT_KEY, text ? text.slice(0, DRAFT_MAX) : null);
}

export function rememberHomeTarget(target: HomeTarget): void {
  session.target = target;
  store(TARGET_KEY, target === 'chat' ? 'chat' : null);
}

export function resetHomeSession(): void {
  session.draft = '';
  session.target = 'assistant';
  session.scrollTop = 0;
  session.focused = false;
  session.caret = null;
  store(DRAFT_KEY, null);
  store(TARGET_KEY, null);
}

export function readBriefOpen(): boolean {
  return stored(BRIEF_KEY) === '1';
}

export function saveBriefOpen(open: boolean): void {
  store(BRIEF_KEY, open ? '1' : null);
}
