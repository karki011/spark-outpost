import { readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pastedSecretKinds } from '@spark-outpost/contracts';

interface Vault {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(bytes: Buffer): string;
}

export function createElevenLabs(dir: string, vault: Vault, request: typeof fetch) {
  const file = path.join(dir, 'voice-key.enc');
  let key: string | undefined;
  async function load() {
    try {
      const encrypted = await readFile(file);
      if (vault.isEncryptionAvailable()) key = vault.decryptString(encrypted);
    } catch {
      key = undefined;
    }
  }
  async function save(value: unknown) {
    if (typeof value !== 'string' || value.length > 512) return false;
    if (value === '') {
      await rm(file, { force: true });
      key = undefined;
      return true;
    }
    if (!vault.isEncryptionAvailable() || !/^[!-~]{12,512}$/.test(value)) return false;
    await mkdir(dir, { recursive: true });
    await writeFile(file, vault.encryptString(value), { mode: 0o600 });
    key = value;
    return true;
  }
  async function render(text: string, voice = 'JBFqnCBsd6RMkjVDRZzb', signal: AbortSignal) {
    if (!key || !/^[-\w]{1,80}$/.test(voice) || pastedSecretKinds(text).length) return;
    const response = await request(
      'https://api.elevenlabs.io/v1/text-to-speech/' +
        voice +
        '/stream?output_format=mp3_44100_128',
      {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        headers: { 'xi-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
      },
    );
    if (
      !response.ok ||
      !response.body ||
      !response.headers.get('content-type')?.startsWith('audio/')
    )
      return;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > 5000000) {
        await reader.cancel();
        return;
      }
      chunks.push(item.value);
    }
    return size ? Buffer.concat(chunks).toString('base64') : undefined;
  }
  return { load, save, configured: () => Boolean(key), render };
}
