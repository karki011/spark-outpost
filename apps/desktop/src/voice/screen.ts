import { createInterface } from 'node:readline';
import { execFile } from 'node:child_process';
import {
  API_TOKEN_HEADER,
  guideTarget,
  guideInk,
  macAppRefusal,
  type MacAppFacts,
  type ScreenAction,
  type ScreenResult,
} from '@spark-outpost/contracts';
import { askLocalVision, unloadLocalVision } from './local-vision.ts';

interface Options {
  macPath: string;
  origin: string;
  apiToken: string;
}
interface Reply extends MacAppFacts, Omit<ScreenResult, 'name'> {
  ok: boolean;
  token: string;
  guideKey?: string;
  bounds?: unknown;
}
function readNative(path: string, request: object, signal: AbortSignal, onClick?: () => void) {
  return new Promise<Reply>((resolve, reject) => {
    const guide = 'op' in request && request.op === 'guide';
    const child = execFile(
      path,
      ['--screen'],
      { timeout: guide ? 35000 : 9000, maxBuffer: 4 * 1024 * 1024, signal },
      (error, out) => {
        if (error) return reject(error);
        try {
          resolve(JSON.parse(out) as Reply);
        } catch {
          reject(new Error('Invalid reply'));
        }
      },
    );
    if (guide && child.stdout) {
      const lines = createInterface({ input: child.stdout });
      let started = false;
      lines.on('line', (line) => {
        if (started) {
          if (line === 'clicked' && !signal.aborted) onClick?.();
          lines.close();
          return;
        }
        try {
          resolve(JSON.parse(line) as Reply);
          started = true;
        } catch {
          reject(new Error('Invalid guide'));
          child.kill();
        }
      });
    }
    child.stdin?.on('error', reject);
    child.stdin?.end(JSON.stringify(request) + '\n');
  });
}
export async function macControlEnabled(options: Options, signal: AbortSignal) {
  const response = await fetch(options.origin + '/api/setup', {
    headers: { [API_TOKEN_HEADER]: options.apiToken },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  return (
    response.ok &&
    ((await response.json()) as { profile?: { macControl?: boolean } }).profile?.macControl === true
  );
}
interface RequestState {
  id: string;
  question: string;
  controller: AbortController;
  busy: boolean;
  guide?: AbortController;
  front?: Reply;
  shot?: Reply | undefined;
  target?: string | undefined;
}
export function createScreen(
  options: Options,
  pids: () => Set<number>,
  native = readNative,
  allowed = macControlEnabled,
) {
  let state: RequestState | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function drop() {
    clearTimeout(timer);
    state?.controller.abort();
    state = undefined;
  }
  function clear() {
    drop();
    void unloadLocalVision();
  }
  async function run(
    value: unknown,
    local: boolean,
    clicked?: (id: string) => void,
  ): Promise<ScreenResult> {
    const invalid = { error: 'changed' };
    if (!value || typeof value !== 'object') return invalid;
    const { op, id, question } = value as ScreenAction;
    if (typeof id !== 'string' || !id || id.length > 100) return invalid;
    if (op === 'front') {
      if (typeof question !== 'string' || !question.trim() || question.length > 1000)
        return invalid;
      drop();
      state = { id, question, busy: false, controller: new AbortController() };
      timer = setTimeout(drop, 90000);
    }
    const item = state;
    if (!item || item.id !== id) return invalid;
    if (op === 'cancel') {
      drop();
      return {};
    }
    if (item.busy) return invalid;
    item.busy = true;
    const signal = item.controller.signal;
    try {
      if (!(await allowed(options, signal))) {
        if (item === state) drop();
        return { error: 'disabled' };
      }
      signal.throwIfAborted();
      if (op === 'front') {
        const front = await native(options.macPath, { op }, signal);
        if (!front.ok) return { error: front.error ?? 'unavailable' };
        if (signal.aborted || macAppRefusal(front, pids())) return { error: 'unavailable' };
        item.front = front;
        return { name: front.name, window: front.window ?? '' };
      }
      if (!item.front) return invalid;
      const { pid, bundleId, token } = item.front;
      item.guide?.abort();
      const label = guideTarget(item.question);
      if (op === 'guide' && label) {
        item.shot = undefined;
        const ink = guideInk(value);
        if (ink === null) return invalid;
        const guide = new AbortController();
        item.guide = guide;
        let consumed = false;
        const result = await native(
          options.macPath,
          { op, pid, bundleId, token, target: label, ...ink },
          AbortSignal.any([signal, guide.signal]),
          () => {
            if (!consumed && item === state && !guide.signal.aborted && ink.style) {
              consumed = true;
              item.shot = undefined;
              clicked?.(id);
            }
          },
        );
        if (
          signal.aborted ||
          !result.ok ||
          !result.bounds ||
          result.pid !== pid ||
          result.bundleId !== bundleId ||
          result.token !== token
        )
          return { error: result.error ?? 'not_found' };
        if (consumed) return {};
        clearTimeout(timer);
        timer = setTimeout(drop, 90000);
        if (result.guideKey) {
          item.shot = result;
          item.target = label;
          return { pointed: true, target: label };
        }
        return { pointed: true };
      }
      if (op === 'ask' && local && item.shot?.image) {
        const image = item.shot.image;
        item.shot = undefined;
        const answer = await askLocalVision(item.question, image, signal);
        return signal.aborted ? invalid : { answer };
      }
      if (op === 'press' && item.target && item.shot?.bounds) {
        const request = {
          op: item.shot.guideKey ? 'guidePress' : op,
          pid,
          bundleId,
          token: item.shot.guideKey ?? item.shot.token,
          ...(item.shot.image && { visual: true }),
          target: item.target,
          approved: true,
        };
        item.shot = undefined;
        const result = await native(options.macPath, request, signal);
        return result.ok && !signal.aborted
          ? { pressed: true }
          : { error: result.error ?? 'press_failed' };
      }
      if (op !== 'read' && op !== 'visual') return invalid;
      item.shot = undefined;
      const target =
        label ??
        /^(?:please )?(?:click|press|tap) (?:the )?(.+?)(?: button)?[.!?]*$/i.exec(
          item.question.trim(),
        )?.[1];
      const shot = await native(
        options.macPath,
        { op: 'read', pid, bundleId, token, visual: op === 'visual', target },
        signal,
      );
      if (!shot.ok) return { error: shot.error ?? 'unavailable' };
      if (
        signal.aborted ||
        shot.pid !== pid ||
        shot.bundleId !== bundleId ||
        macAppRefusal(shot, pids())
      )
        return invalid;
      item.shot = shot;
      item.target = shot.bounds ? target : undefined;
      return {
        text: shot.text ?? '',
        ...(shot.image && { image: shot.image }),
        ...(item.target && { target: item.target }),
      };
    } catch {
      return { error: op === 'ask' ? 'vision' : 'unavailable' };
    } finally {
      item.busy = false;
    }
  }
  return { run, clear };
}
