import { it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { createVisionSetup } from './ollama-setup.ts';
const mocks = vi.hoisted(() => ({
  file: vi.fn(),
  exec: vi.fn(),
  spawn: vi.fn(),
  status: vi.fn(),
  pull: vi.fn(),
}));
vi.mock('node:fs', () => ({ existsSync: mocks.file }));
vi.mock('node:child_process', () => ({ execFile: mocks.exec, spawn: mocks.spawn }));
vi.mock('./local-vision.ts', () => ({
  localVisionStatus: mocks.status,
  downloadLocalVision: mocks.pull,
}));
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
it.runIf(process.platform === 'darwin')(
  'detects Homebrew without installing until clicked, starts locally and stops only the owned process',
  async () => {
    let installed = false;
    const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
    mocks.file.mockImplementation(
      (name: string) => name.endsWith('/bin/brew') || (installed && name.endsWith('/bin/ollama')),
    );
    mocks.status.mockResolvedValue('unavailable');
    mocks.exec.mockImplementation((_cmd, _args, _options, callback) => {
      installed = true;
      callback(null, '');
    });
    mocks.spawn.mockImplementation(() => {
      mocks.status.mockResolvedValue('missing');
      return child;
    });
    const setup = createVisionSetup();
    expect(await setup.handle('status')).toBe('install');
    expect(await setup.handle('start')).toBe('error');
    expect(mocks.exec).not.toHaveBeenCalled();
    expect(await setup.handle('install')).toBe('missing');
    expect(mocks.exec).toHaveBeenCalledWith(
      expect.stringMatching(/\/bin\/brew$/),
      ['install', 'ollama'],
      expect.anything(),
      expect.any(Function),
    );
    expect(mocks.spawn).toHaveBeenCalledWith(
      expect.stringMatching(/\/bin\/ollama$/),
      ['serve'],
      expect.objectContaining({ env: expect.objectContaining({ OLLAMA_HOST: '127.0.0.1:11434' }) }),
    );
    expect(mocks.pull).not.toHaveBeenCalled();
    setup.dispose();
    expect(child.kill).toHaveBeenCalledOnce();
  },
);
it('leaves an existing service alone', async () => {
  mocks.status.mockResolvedValue('ready');
  const setup = createVisionSetup();
  expect(await setup.handle('install')).toBe('ready');
  setup.dispose();
  expect(mocks.spawn).not.toHaveBeenCalled();
  expect(mocks.exec).not.toHaveBeenCalled();
});

it.runIf(process.platform === 'darwin')(
  'stops its own service if cancelled during the final status check',
  async () => {
    const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
    const setup = createVisionSetup();
    mocks.file.mockImplementation((name: string) => name.endsWith('/bin/ollama'));
    mocks.spawn.mockReturnValue(child);
    mocks.status
      .mockResolvedValueOnce('unavailable')
      .mockResolvedValueOnce('missing')
      .mockImplementationOnce(async () => {
        setup.cancel();
        return 'missing';
      });
    expect(await setup.handle('start')).toBe('error');
    expect(child.kill).toHaveBeenCalledOnce();
  },
);
