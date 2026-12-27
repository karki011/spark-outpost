import type { VoiceModelFile } from '@spark-outpost/contracts';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { modelPath, modelPresent, downloadModel, type FetchModel } from './model.ts';

function asset(file: string, size: number, sha256: string): VoiceModelFile {
  return {
    file: file.split('/').pop()!,
    size,
    sha256,
    url:
      'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/' +
      file,
  };
}
export const files = {
  model: asset(
    'onnx/model_quantized.onnx',
    92361116,
    'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
  ),
  tokens: asset(
    'tokenizer.json',
    3497,
    '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
  ),
  heart: asset(
    'voices/af_heart.bin',
    522240,
    'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  ),
  michael: asset(
    'voices/am_michael.bin',
    522240,
    '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
  ),
};
export async function verified(dir: string, model: VoiceModelFile) {
  if (!(await modelPresent(dir, model))) throw Error('Missing Kokoro data');
  const data = await readFile(modelPath(dir, model));
  if (createHash('sha256').update(data).digest('hex') !== model.sha256)
    throw Error('Invalid Kokoro data');
  return data;
}
export async function installKokoro(dir: string, fetch: FetchModel, signal: AbortSignal) {
  for (const model of Object.values(files)) {
    signal.throwIfAborted();
    if (
      await verified(dir, model).then(
        () => true,
        () => false,
      )
    )
      continue;
    await downloadModel({ dir, model, fetch, signal, progress: () => {} });
  }
}
