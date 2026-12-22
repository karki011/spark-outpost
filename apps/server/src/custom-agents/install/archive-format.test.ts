import { describe, expect, it } from 'vitest';
import { ArchiveListing, archiveFormat, checkLinkTarget } from './archive-format.ts';

const listing = (maxEntries = 100, maxUnpackedBytes = 1000) =>
  new ArchiveListing({ maxEntries, maxUnpackedBytes });
const unsafe = expect.objectContaining({ reason: 'unsafe_archive' });
const tooLarge = expect.objectContaining({ reason: 'too_large' });

describe('the format of a download', () => {
  it.each([
    ['1f8b0800', 'gzip'],
    ['425a6839', 'bzip2'],
    ['504b0304', 'zip'],
    ['cffaedfe', 'program'],
    ['cafebabe', 'program'],
    ['23212f62', 'program'],
    ['425a6830', null],
    ['504b0506', null],
    ['7f454c46', null],
    ['3c21444f', null],
    ['1f8b', null],
    ['', null],
  ])('is read from the bytes %s', (hex, format) => {
    expect(archiveFormat(Buffer.from(hex, 'hex'))).toBe(format);
  });
});

describe('an archive listing', () => {
  it('knows the kind of every path, whatever its case or accents', () => {
    const files = listing();
    files.addFolder('./');
    files.addFolder('App');
    files.addFolder('App/');
    files.addFile('./App/bin/caf\u00e9', 10);
    files.addLink('App/current', 'bin');
    files.addHardLink('App/again', 'App/bin/caf\u00e9');
    expect(files.kindOf('app')).toBe('folder');
    expect(files.kindOf('App/bin')).toBe('folder');
    expect(files.kindOf('App/bin/cafe\u0301')).toBe('file');
    expect(files.kindOf('App/current')).toBe('link');
    expect(files.kindOf('App/again')).toBe('file');
    expect(files.kindOf('App/other')).toBeUndefined();
  });

  it.each([
    '/etc/passwd',
    '../up',
    'a/../../up',
    '',
    './',
    'a\nb',
    'a\0b',
    'x'.repeat(256),
    'a/'.repeat(600) + 'b',
  ])('refuses the name %j', (name) => {
    expect(() => listing().addFile(name, 0)).toThrow(unsafe);
  });

  it('refuses the same file twice, also in another case', () => {
    const files = listing();
    files.addFile('bin/demo', 0);
    expect(() => files.addFile('./bin//demo', 0)).toThrow(unsafe);
    expect(() => files.addFile('BIN/Demo', 0)).toThrow(unsafe);
    expect(() => files.addFolder('bin/demo')).toThrow(unsafe);
    expect(() => files.addLink('bin', 'x')).toThrow(unsafe);
  });

  it('refuses to write through a link or a file', () => {
    const files = listing();
    files.addLink('Out', 'somewhere');
    files.addFile('demo', 0);
    expect(() => files.addFile('out/x', 0)).toThrow(unsafe);
    expect(() => files.addFolder('Out/deep/er')).toThrow(unsafe);
    expect(() => files.addFile('demo/x', 0)).toThrow(unsafe);
  });

  it('refuses a hard link to anything but a file it holds', () => {
    const files = listing();
    files.addLink('link', 'demo');
    for (const target of ['/etc/passwd', '../x', 'missing', 'link']) {
      expect(() => files.addHardLink('new', target)).toThrow(unsafe);
    }
  });

  it('counts files, the folders above them and their size', () => {
    const files = listing(3);
    files.addFile('a/b/c', 1000);
    expect(() => files.addFile('d', 0)).toThrow(tooLarge);
    expect(() => listing(100, 1000).addFile('big', 1001)).toThrow(tooLarge);
  });
});

describe('a link target', () => {
  it.each([
    [0, 'demo'],
    [0, './lib/demo'],
    [2, '../../demo'],
    [1, '..'],
  ])('may stay inside from depth %i: %s', (depth, target) => {
    expect(() => checkLinkTarget(depth, target)).not.toThrow();
  });

  it.each([
    [0, '/etc'],
    [0, '..'],
    [1, '../../etc'],
    [3, 'loop/../../etc'],
    [3, ''],
  ])('may not leave from depth %i: %j', (depth, target) => {
    expect(() => checkLinkTarget(depth, target)).toThrow(unsafe);
  });
});
