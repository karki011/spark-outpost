import { execFileSync } from 'node:child_process';
import { crc32, deflateRawSync, gzipSync } from 'node:zlib';

export interface TarItem {
  name: string;
  body?: string | Buffer;
  type?: string;
  target?: string;
  mode?: number;
  size?: number;
  attributes?: Record<string, string>;
}

function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 1, '0')}\0`;
}

function padded(body: Buffer): Buffer {
  return Buffer.concat([body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}

function tarHeader(item: TarItem, size: number): Buffer {
  const header = Buffer.alloc(512);
  header.write(item.name, 0, 100);
  header.write(octal(item.mode ?? 0o755, 8), 100);
  header.write(octal(0, 8), 108);
  header.write(octal(0, 8), 116);
  header.write(octal(size, 12), 124);
  header.write(octal(0, 12), 136);
  header.write('        ', 148);
  header.write(item.type ?? '0', 156);
  header.write(item.target ?? '', 157, 100);
  header.write('ustar\x0000', 257);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return header;
}

function attributeLines(attributes: Record<string, string>): Buffer {
  const lines = Object.entries(attributes).map(([key, value]) => {
    const rest = Buffer.byteLength(` ${key}=${value}\n`);
    let length = rest + 1;
    while (String(length).length + rest !== length) length += 1;
    return `${length} ${key}=${value}\n`;
  });
  return Buffer.from(lines.join(''));
}

function tarItem(item: TarItem): Buffer[] {
  const body = Buffer.from(item.body ?? '');
  const extra = item.attributes ? attributeLines(item.attributes) : null;
  return [
    ...(extra ? [tarHeader({ name: 'attributes', type: 'x' }, extra.length), padded(extra)] : []),
    tarHeader(item, item.size ?? body.length),
    padded(body),
  ];
}

export function tarOf(items: readonly TarItem[]): Buffer {
  return Buffer.concat([...items.flatMap(tarItem), Buffer.alloc(1024)]);
}

export function gzipTar(items: readonly TarItem[]): Buffer {
  return gzipSync(tarOf(items));
}

export function bzip2Tar(items: readonly TarItem[]): Buffer {
  return execFileSync('/usr/bin/bzip2', ['-c'], { input: tarOf(items) });
}

export interface ZipItem {
  name: string;
  body?: string | Buffer;
  mode?: number;
  flags?: number;
  method?: number;
  localName?: string;
  claimedSize?: number;
  extra?: Buffer;
  offset?: number;
}

export const ZIP_LINK = 0o120777;

export function zipOf(items: readonly ZipItem[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let at = 0;
  for (const item of items) {
    const body = Buffer.from(item.body ?? '');
    const method = item.method ?? 8;
    const packed = method === 8 ? deflateRawSync(body) : body;
    const name = Buffer.from(item.name);
    const localName = Buffer.from(item.localName ?? item.name);
    const extra = item.extra ?? Buffer.alloc(0);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(item.flags ?? 0, 2);
    shared.writeUInt16LE(method, 4);
    shared.writeUInt16LE(0x21, 8);
    shared.writeUInt32LE(crc32(body), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(item.claimedSize ?? body.length, 18);
    shared.writeUInt16LE(name.length, 22);
    shared.writeUInt16LE(extra.length, 24);
    const central = Buffer.alloc(46);
    central.write('PK\x01\x02', 0, 'latin1');
    central.writeUInt16LE(0x031e, 4);
    shared.copy(central, 6);
    central.writeUInt32LE(((item.mode ?? 0o100755) << 16) >>> 0, 38);
    central.writeUInt32LE(item.offset ?? at, 42);
    centrals.push(central, name, extra);
    shared.writeUInt16LE(localName.length, 22);
    const local = Buffer.concat([
      Buffer.from('PK\x03\x04', 'latin1'),
      shared,
      localName,
      extra,
      packed,
    ]);
    locals.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, directory, end]);
}
