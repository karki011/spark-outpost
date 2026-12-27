import type { createVoice } from './voice.ts';
import { modelPresent } from './model.ts';
import { utilityProcess } from 'electron';
import type { KokoroVoice } from '@spark-outpost/contracts';
import { fileURLToPath } from 'node:url';
import { files, installKokoro } from './kokoro-files.ts';
import type { FetchModel } from './model.ts';

export function createKokoro(dir: string, fetch: FetchModel) {
  let worker: Electron.UtilityProcess | undefined;
  let idle: NodeJS.Timeout | undefined;
  let download: AbortController | undefined;
  let cancel: (() => void) | undefined;
  function release() {
    clearTimeout(idle);
    worker?.kill();
    worker = undefined;
  }
  function stop() {
    download?.abort();
    cancel?.();
    release();
  }
  let previewOwner: number | undefined;
  let downloadOwner: number | undefined;
  return {
    stop,
    async action(
      voice: Pick<ReturnType<typeof createVoice>, 'speak' | 'hush'>,
      owner: number,
      action: unknown,
    ): Promise<boolean> {
      if (action === 'status')
        return (
          await Promise.all(Object.values(files).map((file) => modelPresent(dir, file)))
        ).every(Boolean);
      if (action === 'cancel') {
        if (downloadOwner === owner) download?.abort();
        if (previewOwner === owner) voice.hush();
        return true;
      }
      if (action === 'install') {
        if (download) return false;
        downloadOwner = owner;
        try {
          return await this.install();
        } finally {
          downloadOwner = undefined;
        }
      }
      if (action !== 'heart' && action !== 'michael') return false;
      return new Promise<boolean>((resolve) => {
        const id = voice.speak(
          owner,
          "Hi, I'm Spark. What would you like to work on today?",
          action,
          (ok) => {
            previewOwner = undefined;
            resolve(ok);
          },
        );
        if (id) previewOwner = owner;
        else resolve(false);
      });
    },
    async install() {
      if (download) return false;
      download = new AbortController();
      try {
        await installKokoro(dir, fetch, download.signal);
        return !download.signal.aborted;
      } catch {
        return false;
      } finally {
        download = undefined;
      }
    },
    async render(text: string, voice: KokoroVoice, signal: AbortSignal) {
      signal.throwIfAborted();
      if (text.length > 180 || cancel) throw Error('Kokoro unavailable');
      clearTimeout(idle);
      const fresh = !worker;
      const child = (worker ??= utilityProcess.fork(
        fileURLToPath(new URL('./kokoro-worker.js', import.meta.url)),
        [],
        { serviceName: 'Spark local speech' },
      ));
      if (fresh)
        child.once('exit', () => {
          if (worker === child) worker = undefined;
        });
      return new Promise<string>((resolve, reject) => {
        const fail = () => finish(null);
        const finish = (audio: unknown) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', fail);
          child.off('exit', fail);
          child.off('message', finish);
          cancel = undefined;
          if (typeof audio !== 'string' || !audio) {
            release();
            reject(Error('Kokoro unavailable'));
            return;
          }
          idle = setTimeout(release, 60000);
          resolve(audio);
        };
        const timer = setTimeout(fail, 12000);
        cancel = fail;
        signal.addEventListener('abort', fail, { once: true });
        child.once('exit', fail);
        child.once('message', finish);
        try {
          child.postMessage({ text, voice, dir });
        } catch {
          fail();
        }
      });
    },
  };
}
