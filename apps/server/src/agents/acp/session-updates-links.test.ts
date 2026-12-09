import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { createUpdateMapper } from './session-updates.ts';
import { opensPullRequest, pullRequestHead } from './tool-titles.ts';

const link = (uri: string, name: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'resource_link', uri, name },
});

describe('pull request links', () => {
  it('captures every pull request a PR-creating tool printed, and shared resource links, once', () => {
    const mapper = createUpdateMapper();
    const pr = 'https://github.com/o/r/pull/12';
    expect(
      mapper.map({
        sessionUpdate: 'tool_call',
        toolCallId: 'gh',
        title: 'gh pr create',
        status: 'in_progress',
        content: [{ type: 'content', content: { type: 'text', text: `Created ${pr}\n` } }],
      }),
    ).toEqual([
      { kind: 'step_started', name: 'gh pr create', tool: true },
      { kind: 'link', url: pr, title: 'o/r#12', source: 'tool_output' },
    ]);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'gh',
        status: 'completed',
        rawOutput: { stdout: `${pr}\nhttps://github.com/o/r/pull/13` },
      }),
    ).toEqual([
      {
        kind: 'link',
        url: 'https://github.com/o/r/pull/13',
        title: 'o/r#13',
        source: 'tool_output',
      },
      expect.objectContaining({ kind: 'step_finished', name: 'gh pr create' }),
    ]);
    expect(mapper.map(link('https://github.com/o/r/pull/14', 'PR 14'))).toEqual([
      {
        kind: 'link',
        url: 'https://github.com/o/r/pull/14',
        title: 'o/r#14',
        source: 'resource_link',
      },
      { kind: 'text_delta', delta: '[PR 14](https://github.com/o/r/pull/14)' },
    ]);
  });

  it('ignores pull requests that tools only list or mention', () => {
    const mapper = createUpdateMapper();
    const listing = JSON.stringify({
      pulls: [
        { url: 'https://github.com/o/r/pull/2177' },
        { url: 'https://github.com/o/r/pull/2176' },
      ],
    });
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'list',
      title: 'mcp__spark__spark_pull_requests',
      status: 'pending',
      rawInput: {},
    });
    const outputs = mapper.map({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'list',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: listing } }],
      rawOutput: listing,
    });
    expect(outputs.filter((output) => output.kind === 'link')).toEqual([]);
  });

  it('records the link once the streamed input shows the tool opens a pull request', () => {
    const mapper = createUpdateMapper();
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'bash',
      title: 'Terminal',
      status: 'pending',
      rawInput: {},
    });
    const outputs = mapper.map({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'bash',
      status: 'completed',
      rawInput: { command: 'gh pr create --fill' },
      rawOutput: 'https://github.com/o/r/pull/21\n',
    });
    expect(outputs.filter((output) => output.kind === 'link')).toEqual([
      {
        kind: 'link',
        url: 'https://github.com/o/r/pull/21',
        title: 'o/r#21',
        source: 'tool_output',
      },
    ]);
  });

  it('names the head the command gave when it printed one pull request', () => {
    const mapper = createUpdateMapper();
    const command =
      'git push -u origin CP-52583-projects-rename && gh pr create --head CP-52583-projects-rename --fill';
    const outputs = mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'bash',
      title: 'Terminal',
      status: 'completed',
      rawInput: { command },
      rawOutput: 'https://github.com/o/r/pull/2933\n',
    });
    expect(outputs.filter((output) => output.kind === 'link')).toEqual([
      {
        kind: 'link',
        url: 'https://github.com/o/r/pull/2933',
        title: 'o/r#2933',
        source: 'tool_output',
        head: 'CP-52583-projects-rename',
      },
    ]);
  });

  it('reads the head from gh pr create only when one pull request is created', () => {
    expect(pullRequestHead({ command: 'gh pr create -H octo:feature/x --fill' })).toBe('feature/x');
    expect(pullRequestHead({ command: "gh pr create --head='CP-1' -t T" })).toBe('CP-1');
    expect(pullRequestHead({ command: 'gh pr create --fill' })).toBeNull();
    expect(
      pullRequestHead({ command: 'gh pr create --title "Fix --head parsing" --head feature/x' }),
    ).toBe('feature/x');
    expect(pullRequestHead({ command: 'gh pr create -t "-H nope" -Hfeature/y' })).toBe('feature/y');
    expect(pullRequestHead({ command: 'gh pr create --body "use --head=z" --fill' })).toBeNull();
    expect(
      pullRequestHead({ command: 'gh pr create --head a --fill; gh pr create --head b --fill' }),
    ).toBeNull();
    expect(
      pullRequestHead({ command: 'gh pr create --fill; git push origin --head x' }),
    ).toBeNull();
  });

  it('knows which tool calls open a pull request', () => {
    expect(opensPullRequest('gh pr create --fill', {})).toBe(true);
    expect(opensPullRequest('Terminal', { command: 'gh pr list' })).toBe(false);
    expect(opensPullRequest('mcp__github__create_pull_request', {})).toBe(true);
    expect(opensPullRequest('mcp__spark__spark_pull_requests', { limit: 10 })).toBe(false);
  });
});

describe('pull requests opened through gh api', () => {
  const pr = 'https://github.com/o/r/pull/54';

  function linksAfter(command: string, output: string) {
    const mapper = createUpdateMapper();
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'bash',
      title: command,
      kind: 'execute',
      status: 'pending',
      rawInput: { command },
    });
    return mapper
      .map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'bash',
        status: 'completed',
        rawOutput: output,
        content: [{ type: 'content', content: { type: 'text', text: output } }],
      })
      .filter((out) => out.kind === 'link');
  }

  it.each([
    'gh api -X POST repos/o/r/pulls -f head=cp-1 -f base=develop -f title=x',
    'gh api repos/o/r/pulls --method POST -f head=me:cp-1 -f base=main',
    'cd /tmp/clone && gh api repos/o/r/pulls -f head=cp-1 -f base=main -f title=x',
  ])('records the link and head of %s', (command) => {
    expect(linksAfter(command, `{"html_url":"${pr}"}`)).toEqual([
      { kind: 'link', url: pr, title: 'o/r#54', source: 'tool_output', head: 'cp-1' },
    ]);
  });

  it('records a GraphQL createPullRequest mutation', () => {
    const command = `gh api graphql -f query='mutation { createPullRequest(input: {}) { pullRequest { url } } }'`;
    expect(linksAfter(command, `{"url":"${pr}"}`)).toMatchObject([{ url: pr }]);
  });

  it('ignores gh api calls that only read or comment', () => {
    expect(opensPullRequest(null, { command: `gh api repos/o/r/pulls` })).toBe(false);
    expect(
      opensPullRequest(null, { command: 'gh api repos/o/r/pulls/54/comments -f body=x' }),
    ).toBe(false);
    expect(linksAfter('gh api repos/o/r/pulls?state=open', `[{"html_url":"${pr}"}]`)).toEqual([]);
  });

  it('reads no head when the call names none', () => {
    expect(pullRequestHead({ command: 'gh api -X POST repos/o/r/pulls --input body.json' })).toBe(
      null,
    );
  });
});
