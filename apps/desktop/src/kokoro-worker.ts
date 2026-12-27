import { InferenceSession, Tensor } from 'onnxruntime-node';
import { files, verified } from './voice/kokoro-files.ts';
import type { KokoroVoice } from '@spark-outpost/contracts';
import { wave } from './voice/kokoro-audio.ts';

async function load(dir: string) {
  const misaki: string = 'misaki-js';
  const { fromDir } = (await import(misaki)) as {
    fromDir(): (accent: string) => Promise<(text: string) => string>;
  };
  const phonemes = await fromDir()('us');
  const vocab: Record<string, number> = JSON.parse((await verified(dir, files.tokens)).toString())
    .model.vocab;
  const model = await InferenceSession.create(await verified(dir, files.model), {
    intraOpNumThreads: 3,
    interOpNumThreads: 1,
  });
  const voices = {
    heart: await verified(dir, files.heart),
    michael: await verified(dir, files.michael),
  };
  return async (text: string, voice: KokoroVoice) => {
    const ids = Array.from(phonemes(text), (c) => vocab[c]).filter(
      (n): n is number => n !== undefined,
    );
    if (!ids.length || ids.length > 510) throw Error('Unsupported text');
    const data = voices[voice];
    const style = new Float32Array(data.buffer, data.byteOffset + ids.length * 1024, 256);
    const result = await model.run({
      input_ids: new Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [
        1,
        ids.length + 2,
      ]),
      style: new Tensor('float32', style, [1, 256]),
      speed: new Tensor('float32', [1], [1]),
    });
    const samples = Object.values(result)[0]?.data;
    if (!(samples instanceof Float32Array) || !samples.length) throw Error('Invalid waveform');
    return wave(samples).toString('base64');
  };
}
let engine: ReturnType<typeof load> | undefined;
process.parentPort.on(
  'message',
  async ({ data }: { data: { text: string; voice: KokoroVoice; dir: string } }) => {
    try {
      engine ??= load(data.dir);
      process.parentPort.postMessage(await (await engine)(data.text, data.voice));
    } catch {
      process.parentPort.postMessage(null);
    }
  },
);
