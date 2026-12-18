import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { olderVersion, parseVersion, parseWhoami, parseWorkspaces } from './account.ts';
import { slackcliService } from './service.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'spark-slackcli-service-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function service(
  found: { file: string | null },
  installable = true,
  installed = '0.21.0',
  signIn: () => Promise<boolean> = async () => true,
) {
  let downloads = 0;
  let asks = 0;
  const made = slackcliService({
    recordFile: join(dir, 'record', 'installed-by-spark'),
    find: async () => (found.file && existsSync(found.file) ? found.file : null),
    account: async () => ({ status: 'ok', workspace: 'Acme', user: 'alice' }),
    installedVersion: async () => {
      asks += 1;
      return installed;
    },
    workspaces: async () => [{ name: 'Acme', isDefault: true }],
    signIn,
    download: async (
      _mayReplace: unknown,
      record: (staged: string, target: string) => Promise<void>,
    ) => {
      downloads += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      found.file = join(dir, 'slackcli');
      await writeFile(found.file, 'stand-in');
      await record(found.file, found.file);
      return found.file;
    },
    installable,
  });
  return { made, downloads: () => downloads, asks: () => asks };
}

async function own(): Promise<string> {
  const file = join(dir, 'own-slackcli');
  await writeFile(file, 'theirs');
  return file;
}

describe('slackcli status', () => {
  it('reports not installed without checking a sign-in', async () => {
    expect(await service({ file: null }).made.status()).toEqual({
      path: null,
      installedBySpark: false,
      installable: true,
      version: '0.21.0',
      installedVersion: null,
      updateAvailable: false,
      signingIn: false,
      signInFailed: false,
      account: null,
      workspaces: [],
    });
  });

  it('tells the user’s own copy from the one Spark installed', async () => {
    const mine = await service({ file: await own() }).made.status();
    expect(mine).toMatchObject({ installedBySpark: false, account: { user: 'alice' } });
    const { made } = service({ file: null });
    expect(await made.install()).toMatchObject({
      path: join(dir, 'slackcli'),
      installedBySpark: true,
    });
  });

  it('never downloads over or removes a copy the user installed', async () => {
    const file = await own();
    const { made, downloads } = service({ file });
    await made.install();
    expect(downloads()).toBe(0);
    expect((await made.remove()).path).toBe(file);
  });

  it('stops treating the file as its own once the user replaces it', async () => {
    const found = { file: null as string | null };
    const { made, downloads } = service(found, true, '0.20.0');
    await made.install();
    await writeFile(found.file!, 'the user put a different build here');
    expect((await made.status()).installedBySpark).toBe(false);
    await made.update();
    expect(downloads()).toBe(1);
    expect((await made.remove()).path).toBe(found.file);
  });

  it('runs install, update and uninstall one at a time, each to its end', async () => {
    const { made, downloads } = service({ file: null }, true, '0.20.0');
    const [installed, updated, removed, again] = await Promise.all([
      made.install(),
      made.update(),
      made.remove(),
      made.install(),
    ]);
    expect(installed.installedBySpark).toBe(true);
    expect(updated.installedBySpark).toBe(true);
    expect(removed.path).toBeNull();
    expect(again.installedBySpark).toBe(true);
    expect(downloads()).toBe(3);
  });

  it('carries on after a failed download', async () => {
    const found = { file: null as string | null };
    let fail = true;
    const made = slackcliService({
      recordFile: join(dir, 'record', 'installed-by-spark'),
      find: async () => found.file,
      account: async () => null,
      installedVersion: async () => '0.21.0',
      workspaces: async () => [],
      signIn: async () => true,
      download: async (
        _mayReplace: unknown,
        record: (staged: string, target: string) => Promise<void>,
      ) => {
        if (fail) throw new Error('offline');
        found.file = join(dir, 'slackcli');
        await writeFile(found.file, 'stand-in');
        await record(found.file, found.file);
        return found.file;
      },
      installable: true,
    });
    await expect(made.install()).rejects.toThrow('offline');
    fail = false;
    expect((await made.install()).installedBySpark).toBe(true);
  });

  it('removes the copy Spark installed', async () => {
    const { made } = service({ file: null });
    await made.install();
    expect(await made.remove()).toMatchObject({ path: null, installedBySpark: false });
  });

  it('leaves a file that replaced its copy when uninstalling', async () => {
    const found = { file: null as string | null };
    const { made } = service(found);
    await made.install();
    await rm(found.file!);
    await writeFile(found.file!, 'the user’s own build, longer');
    await made.remove();
    expect(await readFile(found.file!, 'utf8')).toBe('the user’s own build, longer');
    expect((await made.status()).installedBySpark).toBe(false);
  });

  it('downloads once when Install is pressed twice', async () => {
    const { made, downloads } = service({ file: null });
    await Promise.all([made.install(), made.install()]);
    expect(downloads()).toBe(1);
  });

  it('refuses to install where there is no download', async () => {
    await expect(service({ file: null }, false).made.install()).rejects.toThrow('no slackcli');
  });
});

describe('slackcli updates', () => {
  it('offers an update when the installed copy is older than the pinned release', async () => {
    expect(
      (await service({ file: await own() }, true, '0.20.3').made.status()).updateAvailable,
    ).toBe(true);
    expect(
      (await service({ file: await own() }, true, '0.21.0').made.status()).updateAvailable,
    ).toBe(false);
    expect(
      (await service({ file: await own() }, true, '0.22.0').made.status()).updateAvailable,
    ).toBe(false);
    expect(olderVersion('0.9.9', '0.21.0')).toBe(true);
    expect(parseVersion('slackcli 0.21.0 (bun)')).toBe('0.21.0');
    expect(parseVersion('')).toBeNull();
  });

  it('updates only the copy Spark installed', async () => {
    const mine = service({ file: await own() }, true, '0.20.0');
    await mine.made.update();
    expect(mine.downloads()).toBe(0);
    const ours = service({ file: null }, true, '0.20.0');
    await ours.made.install();
    await ours.made.update();
    expect(ours.downloads()).toBe(2);
  });
});

describe('slackcli sign-in', () => {
  it('reports waiting while the browser sign-in runs, once, and then a failure', async () => {
    let finish: (worked: boolean) => void = () => {};
    let started = 0;
    const { made } = service({ file: await own() }, true, '0.21.0', () => {
      started += 1;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    expect((await made.signIn()).signingIn).toBe(true);
    await made.signIn();
    expect(started).toBe(1);
    finish(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await made.status()).toMatchObject({ signingIn: false, signInFailed: true });
  });

  it('does not run slackcli again on every status check while waiting', async () => {
    const { made, asks } = service(
      { file: await own() },
      true,
      '0.21.0',
      () => new Promise(() => {}),
    );
    await made.signIn();
    await made.status();
    await made.status();
    expect(asks()).toBe(1);
  });

  it('keeps its copy when an update fails after the record was written', async () => {
    const found = { file: null as string | null };
    let failing = false;
    const made = slackcliService({
      recordFile: join(dir, 'record', 'installed-by-spark'),
      find: async () => found.file,
      account: async () => null,
      installedVersion: async () => '0.20.0',
      workspaces: async () => [],
      signIn: async () => true,
      download: async (_mayReplace, record) => {
        const file = join(dir, 'slackcli');
        if (failing) {
          await record(join(dir, 'staged'), file);
          throw new Error('disk full');
        }
        await writeFile(file, 'stand-in');
        await record(file, file);
        found.file = file;
        return file;
      },
      installable: true,
    });
    await made.install();
    failing = true;
    await expect(made.update()).rejects.toThrow('disk full');
    failing = false;
    expect((await made.status()).installedBySpark).toBe(true);
    expect((await made.update()).installedBySpark).toBe(true);
  });

  it('answers with the account read after the sign-in, not one read before it', async () => {
    const file = await own();
    const answers: ((account: { status: 'ok'; workspace: string; user: string } | null) => void)[] =
      [];
    let finish: (worked: boolean) => void = () => undefined;
    let signInStarted = false;
    const made = slackcliService({
      recordFile: join(dir, 'record', 'installed-by-spark'),
      find: async () => file,
      account: () => new Promise((resolve) => answers.push(resolve)),
      installedVersion: async () => '0.21.0',
      workspaces: async () => [],
      signIn: () =>
        new Promise((resolve) => {
          finish = resolve;
          signInStarted = true;
        }),
      download: async () => file,
      installable: true,
      now: () => 0,
    });
    const waiting = made.status();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    void made.signIn();
    await vi.waitFor(() => expect(signInStarted).toBe(true));
    finish(true);
    void made.status();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]!(null);
    answers[1]!({ status: 'ok', workspace: 'Acme', user: 'alice' });
    expect(await waiting).toMatchObject({ signingIn: false, account: { user: 'alice' } });
  });

  it('does nothing when slackcli is not installed', async () => {
    expect((await service({ file: null }).made.signIn()).signingIn).toBe(false);
  });
});

describe('reading slackcli auth whoami', () => {
  it('reads the three outcomes', () => {
    const ok = '{"status":"ok","workspace_name":"Acme","user":"alice","auth_type":"browser"}';
    expect(parseWhoami(ok)).toEqual({ status: 'ok', workspace: 'Acme', user: 'alice' });
    const ended = '{"status":"auth_failed","workspace_name":"Acme","error":{"code":"x"}}';
    expect(parseWhoami(ended)).toEqual({ status: 'auth_failed', workspace: 'Acme', user: null });
    expect(parseWhoami('{"status":"unreachable"}')?.status).toBe('unreachable');
  });

  it('lists every signed-in workspace and marks the default', () => {
    const listed =
      '{"default":"acme","workspaces":[{"profile":"acme","workspace_name":"Acme Corp","is_default":true},{"profile":"other","workspace_name":"Other Team","is_default":false}]}';
    expect(parseWorkspaces(listed)).toEqual([
      { name: 'Acme Corp', isDefault: true },
      { name: 'Other Team', isDefault: false },
    ]);
    expect(parseWorkspaces('{"default":null,"workspaces":[]}')).toEqual([]);
    expect(parseWorkspaces('oops')).toEqual([]);
  });

  it('treats no output, text or another shape as not signed in', () => {
    expect(parseWhoami('')).toBeNull();
    expect(parseWhoami('No workspace configured')).toBeNull();
    expect(parseWhoami('{"status":"weird"}')).toBeNull();
  });
});
