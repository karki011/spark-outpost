export const BLOCK = 512;
const PAX_MAX_BYTES = 1024 * 1024;

export class StageRefusedError extends Error {}

export interface TarHeader {
  name: string;
  mode: number;
  size: number;
  type: string;
  linkName: string;
}

export class BlockReader {
  private buffered: Buffer[] = [];
  private length = 0;
  private readonly source: AsyncIterator<Buffer>;

  constructor(source: AsyncIterable<Buffer>) {
    this.source = source[Symbol.asyncIterator]();
  }

  private async fill(bytes: number): Promise<boolean> {
    while (this.length < bytes) {
      const next = await this.source.next();
      if (next.done) return false;
      this.buffered.push(next.value);
      this.length += next.value.length;
    }
    return true;
  }

  async takeOrEnd(bytes: number): Promise<Buffer | null> {
    if (await this.fill(bytes)) return this.cut(bytes);
    if (this.length === 0) return null;
    throw new StageRefusedError('The checkout archive ended part way through.');
  }

  async take(bytes: number): Promise<Buffer> {
    const taken = await this.takeOrEnd(bytes);
    if (!taken) throw new StageRefusedError('The checkout archive ended part way through.');
    return taken;
  }

  private cut(bytes: number): Buffer {
    const all = this.buffered.length === 1 ? this.buffered[0]! : Buffer.concat(this.buffered);
    this.buffered = all.length > bytes ? [all.subarray(bytes)] : [];
    this.length = all.length - bytes;
    return all.subarray(0, bytes);
  }
}

function text(block: Buffer, start: number, length: number): string {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? field.length : end).toString('utf8');
}

function number(block: Buffer, start: number, length: number): number {
  const field = block.subarray(start, start + length);
  if (field[0]! & 0x80) {
    if (field[0] !== 0x80) throw new StageRefusedError('The checkout archive has a bad size.');
    let value = 0;
    for (const byte of field.subarray(1)) {
      value = value * 256 + byte;
      if (value > Number.MAX_SAFE_INTEGER) {
        throw new StageRefusedError('The checkout archive has a bad size.');
      }
    }
    return value;
  }
  const digits = text(block, start, length).trim();
  if (digits === '') return 0;
  if (!/^[0-7]+$/.test(digits)) throw new StageRefusedError('The checkout archive is malformed.');
  return parseInt(digits, 8);
}

function checksumMatches(block: Buffer): boolean {
  let sum = 0;
  for (let index = 0; index < BLOCK; index += 1) {
    sum += index >= 148 && index < 156 ? 32 : block[index]!;
  }
  return sum === number(block, 148, 8);
}

export function isZeroBlock(block: Buffer): boolean {
  return block.every((byte) => byte === 0);
}

export function parseHeader(block: Buffer): TarHeader {
  if (!checksumMatches(block)) throw new StageRefusedError('The checkout archive is malformed.');
  const name = text(block, 0, 100);
  const prefix =
    block.subarray(257, 262).toString('latin1') === 'ustar' ? text(block, 345, 155) : '';
  return {
    name: prefix ? `${prefix}/${name}` : name,
    mode: number(block, 100, 8),
    size: number(block, 124, 12),
    type: String.fromCharCode(block[156]!),
    linkName: text(block, 157, 100),
  };
}

export function padded(size: number): number {
  return Math.ceil(size / BLOCK) * BLOCK;
}

export function parsePax(data: Buffer): Map<string, string> {
  if (data.length > PAX_MAX_BYTES)
    throw new StageRefusedError('The checkout archive is malformed.');
  const records = new Map<string, string>();
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space === -1) break;
    const length = Number(data.subarray(offset, space).toString('latin1'));
    if (!Number.isInteger(length) || length <= 0 || offset + length > data.length) {
      throw new StageRefusedError('The checkout archive is malformed.');
    }
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1));
    offset += length;
  }
  return records;
}
