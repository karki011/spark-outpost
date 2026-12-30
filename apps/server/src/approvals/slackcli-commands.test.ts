import { describe, expect, it } from 'vitest';
import { slackcliCommands, slackcliUse, slackcliUses } from './slackcli-commands.ts';

const use = (line: string) => slackcliUse(line.split(' '));

describe('slackcli command use', () => {
  it.each([
    'slackcli conversations unread --json',
    'slackcli conversations read C123 --limit=50',
    'slackcli conversations members list C123',
    'slackcli search messages outage --in=incidents --json',
    'slackcli --workspace acme canvas read F123',
    'slackcli files download F123 --output ./report.pdf',
    'slackcli messages list-drafts --json',
    'slackcli auth whoami --json',
    'slackcli auth list --check',
    'slackcli update check',
    'slackcli --help',
    'slackcli messages --help',
    'slackcli',
  ])('reads with %s', (line) => {
    expect(use(line)).toBe('read');
  });

  it.each([
    'slackcli messages send --recipient-id=C123 --message=Hello',
    'slackcli messages react --permalink=https://x.slack.com/archives/C1/p1 --emoji=eyes',
    'slackcli messages delete --permalink=https://x.slack.com/archives/C1/p1 --yes',
    'slackcli messages schedule --recipient-id=C123 --message=Later --in=2h',
    'slackcli messages send-draft Dr123 --yes',
    'slackcli conversations mark-read C123 --ts 1.2',
    'slackcli conversations members add C123 U1',
    'slackcli conversations join C123',
    'slackcli saved add --permalink=https://x.slack.com/archives/C1/p1',
    'slackcli canvas edit F123 --operation insert_at_end',
    'slackcli emoji add party ./party.png',
    'slackcli usergroups update S1 --name=Team',
    'slackcli --workspace=acme messages send --recipient-id=C123 --message=Hi',
    'slackcli somethingnew do',
  ])('writes with %s', (line) => {
    expect(use(line)).toBe('write');
  });

  it.each([
    'slackcli auth login-auto',
    'slackcli auth login --token=xoxb-1 --workspace-name=Team',
    'slackcli auth logout',
    'slackcli auth remove acme',
    'slackcli auth set-default acme',
    'slackcli update',
  ])('changes the sign-in or the tool with %s', (line) => {
    expect(use(line)).toBe('sign_in');
  });
});

describe('slackcli commands in a command line', () => {
  it('finds each slackcli call in a pipeline and a chain', () => {
    const line =
      'slackcli conversations unread --json | jq . && /opt/homebrew/bin/slackcli messages send --recipient-id=C1 --message=Done';
    expect(slackcliUses(line)).toEqual(['read', 'write']);
  });

  it('finds a call inside a shell string', () => {
    expect(
      slackcliUses(`bash -c "slackcli messages send --recipient-id=C1 --message=Hi"`),
    ).toContain('write');
  });

  it('finds a call fed through command substitution', () => {
    const line = 'sent=$(slackcli messages send --recipient-id=C1 --message=Deploying --json)';
    expect(slackcliUses(line)).toContain('write');
  });

  it('ignores other programs and the word in data', () => {
    expect(slackcliCommands('echo slackcli-notes.md && ls')).toEqual([]);
    expect(slackcliCommands('git commit -m "use slackcli later"')).toEqual([]);
  });

  it.each([
    'slackcli conversations --message read mark-read C1',
    'slackcli conversations --json mark-read read',
    'slackcli conversations --limit read mark-read C1',
    'slackcli --fields messages send --recipient-id=C1 --message=Hi',
    'slackcli --message conversations read messages send',
    'slackcli messages --message --help send --recipient-id=C1',
  ])('asks when a flag comes before the command words: %s', (command) => {
    expect(slackcliUses(command)).not.toContain('read');
  });

  it('still reads with the workspace picked first and flags after the command', () => {
    expect(
      slackcliUses('slackcli --workspace acme conversations read C1 --json --limit 5'),
    ).toEqual(['read']);
    expect(slackcliUses('slackcli --workspace=acme search messages "outage" --json')).toEqual([
      'read',
    ]);
    expect(slackcliUses('slackcli --json conversations read C1')).toEqual(['read']);
    expect(slackcliUses('slackcli --json messages send --recipient-id=C1')).toEqual(['write']);
    expect(slackcliUses('slackcli conversations --help')).toEqual(['read']);
    expect(slackcliUses('slackcli --version')).toEqual(['read']);
  });

  it('does not trust a call whose words come from xargs', () => {
    expect(slackcliUses('echo "messages send --recipient-id=C1" | xargs slackcli')).not.toContain(
      'read',
    );
    expect(slackcliUses('cat ids | xargs slackcli conversations read')).not.toContain('read');
  });

  it('covers the Windows executable, by name and by path', () => {
    expect(slackcliUses('slackcli.exe messages send --recipient-id=C1 --message=Hi')).toEqual([
      'write',
    ]);
    expect(slackcliUses('/c/Users/me/.local/bin/slackcli.exe auth logout')).toEqual(['sign_in']);
    expect(slackcliUses('SLACKCLI.EXE conversations unread --json')).toEqual(['read']);
  });

  it('keeps the token guide with the sign-in commands', () => {
    expect(slackcliUses('slackcli auth extract-tokens')).toEqual(['sign_in']);
  });

  it('reads quoted words inside a substitution', () => {
    expect(slackcliUses(`echo "$(slackcli --workspace 'acme' auth logout)"`)).toEqual(['sign_in']);
    expect(
      slackcliUses(
        `echo "$(slackcli --workspace "acme" messages send --recipient-id=C1 --message=hi)"`,
      ),
    ).toEqual(['write']);
    expect(slackcliUses(`echo "$(slackcli --workspace 'acme' conversations unread)"`)).toEqual([
      'read',
    ]);
  });

  it('never calls a call a read when its words are cut short', () => {
    expect(slackcliUses('echo "$(slackcli $GROUP logout)"')).toEqual(['write', 'sign_in']);
    expect(slackcliUses('echo "$(slackcli conversations $VERB C1)"')).toEqual(['write', 'write']);
  });

  it('sees a command run from an unquoted heredoc and not text in a quoted one', () => {
    expect(slackcliUses('cat <<EOF\n$(slackcli auth logout)\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('cat <<EOF\n`slackcli messages send --message=hi`\nEOF')).toEqual([
      'write',
    ]);
    expect(slackcliUses("cat <<'EOF'\n$(slackcli auth logout)\nEOF")).toEqual([]);
    expect(slackcliUses("cat <<EOF\n$(slackcli auth logout$(printf ''))\nEOF")).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('cat <<EOF\nrun slackcli auth logout yourself\nEOF')).toEqual([]);
    expect(
      slackcliUses('cat <<EOF\nGenerated at $(date)\nRun slackcli auth logout yourself\nEOF'),
    ).toEqual([]);
    expect(
      slackcliUses('cat <<EOF\nRun slackcli auth logout yourself\nGenerated at $(date "+%s")\nEOF'),
    ).toEqual([]);
    expect(slackcliUses('cat <<EOF\n$(echo ${a:-)}; slackcli auth logout)\nEOF')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('/bin/bash <<EOF\nslackcli auth logout\necho $(date "+%s")\nEOF')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('/usr/bin/env bash <<EOF\nslackcli auth logout\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('true && /bin/sh <<EOF\nslackcli auth logout\nEOF')).toEqual(['sign_in']);
    for (const runner of [
      'exec /bin/sh',
      '  /bin/sh',
      'nohup /opt/x/zsh',
      'X=1 ./mysh',
      'mystery',
    ]) {
      expect(slackcliUses(`${runner} <<EOF\nslackcli auth logout\nEOF`)).toEqual(['sign_in']);
    }
    expect(slackcliUses("/bin/sh <<'EOF'\nslackcli auth logout\nEOF")).toEqual(['sign_in']);
    expect(slackcliUses('cat <<EOF | mystery\nslackcli auth logout\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('/bin/bash -c "$(cat <<EOF\nslackcli auth logout\nEOF\n)"')).toEqual([
      'sign_in',
    ]);
    expect(
      slackcliUses('git commit -m "$(cat <<\'EOF\'\nExplain slackcli auth logout\nEOF\n)"'),
    ).toEqual([]);
    expect(slackcliUses('tee notes.md <<EOF\nrun slackcli auth logout yourself\nEOF')).toEqual([]);
    expect(
      slackcliUses('python3 - <<EOF\nimport os\nos.system("slackcli auth logout")\nEOF'),
    ).toEqual(['sign_in']);
    expect(slackcliUses('mystery "$(cat <<EOF\nslackcli auth logout\nEOF\n)"')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('mystery "$(\ncat <<EOF\nslackcli auth logout\nEOF\n)"')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('bash <<EOF\nslackcli conversations list\nEOF')).toEqual(['read']);
    expect(
      slackcliUses(
        'sh -c true && python3 - <<EOF\nimport os\nos.system("slackcli auth logout")\nEOF',
      ),
    ).toEqual(['sign_in']);
    expect(
      slackcliUses('echo "$(date)"; cat <<EOF\nrun slackcli auth logout yourself\nEOF'),
    ).toEqual([]);
    expect(
      slackcliUses('git commit -m "$(\ncat <<\'EOF\'\nExplain slackcli auth logout\nEOF\n)"'),
    ).toEqual([]);
    expect(
      slackcliUses('(cat <<EOF\nrun slackcli auth logout yourself\nEOF\n) > notes.md'),
    ).toEqual([]);
    expect(slackcliUses('mystery "$(echo ")"; cat <<EOF\nslackcli auth logout\nEOF\n)"')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('mystery <(cat <<EOF\nslackcli auth logout\nEOF\n)')).toEqual(['sign_in']);
    expect(slackcliUses('mystery "a; cat" <<EOF\nslackcli auth logout\nEOF')).toEqual(['sign_in']);
    expect(
      slackcliUses(
        'git x "$(echo ")")"; mystery "$(true; cat <<EOF\nslackcli auth logout\nEOF\n)"',
      ),
    ).toEqual(['sign_in']);
    expect(
      slackcliUses('git commit -m "$(cat > x <<EOF\nslackcli auth logout\nEOF\n. ./x)"'),
    ).toEqual(['sign_in']);
    expect(
      slackcliUses(
        'git commit -m "Title" -m "$(cat <<\'EOF\'\nExplain slackcli auth logout\nEOF\n)"',
      ),
    ).toEqual([]);
    expect(
      slackcliUses('cat > "my notes.md" <<EOF\nrun slackcli auth logout yourself\nEOF'),
    ).toEqual([]);
    expect(slackcliUses('cat <<EOF\n$(echo ")"; slackcli auth logout)\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('cat <<EOF\n$(case x in a) slackcli auth logout;; esac)\nEOF')).toEqual([
      'sign_in',
    ]);
    expect(slackcliUses('cat <<EOF\n$(echo \\); slackcli auth logout)\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('cat <<EOF\n$(echo hi\nslackcli auth logout\nEOF')).toEqual(['sign_in']);
    expect(slackcliUses('cat <<EOF\n$(echo $(slackcli messages send --message=hi))\nEOF')).toEqual([
      'write',
    ]);
  });
});
