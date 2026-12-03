import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { hostedRunSettingsOf, repositoryOf } from './run-settings.ts';

const DATABASE_URL = 'postgres://spark@127.0.0.1:5432/spark_outpost';
const HOSTED = {
  DATABASE_URL,
  SPARK_DEPLOYMENT: 'hosted',
  API_HOST: '0.0.0.0',
  SPARK_PUBLIC_URL: 'https://spark.example.com',
  OIDC_ISSUER: 'https://login.example.com',
  OIDC_CLIENT_ID: 'spark',
  SPARK_ADMIN_EMAILS: 'admin@example.com',
};
const AGENT = {
  SPARK_AGENT_USER: 'spark-agent',
  SPARK_AGENT_HOME: '/home/spark-agent',
  SPARK_WORK_DIR: '/work',
};

describe('hosted run settings', () => {
  it('reads the agent user and the repositories', () => {
    const settings = hostedRunSettingsOf(
      loadConfig({
        ...HOSTED,
        ...AGENT,
        SPARK_REPOSITORIES: 'https://github.com/acme/app.git, https://git.example.com/a/b/tools',
      }),
    );
    expect(settings).toEqual({
      agent: { name: 'spark-agent', home: '/home/spark-agent' },
      workDir: '/work',
      repositories: [
        { id: 'github.com/acme/app', name: 'acme/app', url: 'https://github.com/acme/app.git' },
        {
          id: 'git.example.com/a/b/tools',
          name: 'b/tools',
          url: 'https://git.example.com/a/b/tools.git',
        },
      ],
      testAgent: false,
    });
  });

  it('needs all three agent settings together, and only on a hosted Spark', () => {
    expect(() => loadConfig({ ...HOSTED, SPARK_AGENT_USER: 'spark-agent' })).toThrow(
      /SPARK_AGENT_USER/,
    );
    expect(() => loadConfig({ DATABASE_URL, ...AGENT })).toThrow(/SPARK_AGENT_USER/);
    expect(() => loadConfig({ ...HOSTED, ...AGENT, SPARK_AGENT_USER: 'Root;id' })).toThrow(
      /SPARK_AGENT_USER/,
    );
    expect(() => loadConfig({ ...HOSTED, ...AGENT, SPARK_WORK_DIR: 'work' })).toThrow(
      /SPARK_WORK_DIR/,
    );
  });

  it('refuses repository addresses with a login, port, query or another scheme', () => {
    for (const address of [
      'https://user:token@github.com/acme/app.git',
      'https://token@github.com/acme/app.git',
      'https://github.com:8443/acme/app.git',
      'https://github.com/acme/app.git?x=1',
      'http://github.com/acme/app.git',
      'ssh://git@github.com/acme/app.git',
      'file:///srv/app.git',
      'https://10.0.0.1/acme/app.git',
      'https://github.com/acme/../app.git',
      'https://github.com/acme/app/..git',
      'https://github.com/acme/app/...git',
      'https://github.com/acme/.git',
      'https://github.com/',
    ]) {
      expect([address, repositoryOf(address)]).toEqual([address, null]);
    }
    expect(() =>
      loadConfig({ ...HOSTED, SPARK_REPOSITORIES: 'https://u:p@github.com/acme/app.git' }),
    ).toThrow(/SPARK_REPOSITORIES/);
    expect(() =>
      loadConfig({
        ...HOSTED,
        SPARK_REPOSITORIES: 'https://github.com/acme/app,https://github.com/acme/app.git',
      }),
    ).toThrow(/SPARK_REPOSITORIES/);
  });

  it('allows the fake agent on a hosted Spark only with the test setting', () => {
    expect(() => loadConfig({ ...HOSTED, AGENT_RUNTIME: 'fake' })).toThrow(/AGENT_RUNTIME/);
    expect(() =>
      loadConfig({ ...HOSTED, AGENT_RUNTIME: 'fake', SPARK_HOSTED_TEST_AGENT: 'yes' }),
    ).toThrow(/SPARK_HOSTED_TEST_AGENT/);
    const test = loadConfig({ ...HOSTED, AGENT_RUNTIME: 'fake', SPARK_HOSTED_TEST_AGENT: 'fake' });
    expect(hostedRunSettingsOf(test).testAgent).toBe(true);
    expect(() => loadConfig({ ...HOSTED, SPARK_HOSTED_TEST_AGENT: 'fake' })).toThrow(
      /SPARK_HOSTED_TEST_AGENT/,
    );
    expect(
      hostedRunSettingsOf({ ...test, AGENT_RUNTIME: 'acp', SPARK_HOSTED_TEST_AGENT: 'fake' })
        .testAgent,
    ).toBe(false);
    expect(loadConfig({ DATABASE_URL, AGENT_RUNTIME: 'fake' }).AGENT_RUNTIME).toBe('fake');
  });
});
