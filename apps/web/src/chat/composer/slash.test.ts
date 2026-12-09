import { describe, expect, it } from 'vitest';
import {
  blockedMessage,
  clientCommand,
  effortHint,
  expandInlineSkills,
  filterSlashItems,
  findSlashQuery,
  inlineSlashItems,
  loadedPluginCommands,
  parseSlash,
  planPrompt,
  reviewPrompt,
  skillCommand,
  slashItems,
  typedCommandNote,
} from './slash.ts';

const context = { agentName: 'Codex' };

const agent = [
  { name: 'compact', description: 'Summarize the conversation', hint: null },
  { name: 'review', description: 'Codex review', hint: null },
  { name: 'logout', description: 'Sign out', hint: null },
  { name: 'mcp', description: 'Codex MCP list', hint: null },
  { name: 'status', description: 'Show token usage', hint: null },
  { name: 'rename', description: '', hint: 'new name' },
];

describe('findSlashQuery', () => {
  it('finds the command word the caret is in, at the start or later in the message', () => {
    expect(findSlashQuery('/com', 4)).toEqual({ query: 'com', start: 0, end: 4 });
    expect(findSlashQuery('/', 1)).toEqual({ query: '', start: 0, end: 1 });
    expect(findSlashQuery('/compact now', 12)).toBeNull();
    expect(findSlashQuery('what about /usr', 15)).toEqual({ query: 'usr', start: 11, end: 15 });
    expect(findSlashQuery('use /sh here', 7)).toEqual({ query: 'sh', start: 4, end: 7 });
    expect(findSlashQuery('first\n/', 7)).toEqual({ query: '', start: 6, end: 7 });
  });

  it('ignores a slash inside a word and a caret outside the word', () => {
    expect(findSlashQuery('src/chat', 8)).toBeNull();
    expect(findSlashQuery('and/or', 4)).toBeNull();
    expect(findSlashQuery('use /ship now', 13)).toBeNull();
  });
});

describe('commands later in a message', () => {
  const skills = [{ name: 'ship', description: 'Ship it', path: '.claude/skills/ship/SKILL.md' }];
  const items = slashItems(agent, { ...context, skills });

  it('offers skills and the commands that act at once, never ones that need the whole message', () => {
    expect(inlineSlashItems(items).map((item) => item.name)).toEqual([
      'fresh',
      'model',
      'effort',
      'mcp',
      'ship',
    ]);
  });

  it('turns a skill named mid-sentence into a plain request', () => {
    expect(expandInlineSkills('fix the bug, then /ship it', items)).toBe(
      'fix the bug, then the "ship" skill it',
    );
    expect(expandInlineSkills('run /Ship.', items)).toBe('run the "ship" skill.');
  });

  it('treats a skill the agent also advertises as a skill, and only under its own name', () => {
    const advertised = slashItems(
      [
        ...agent,
        { name: 'ship', description: '', hint: null },
        { name: 'review:ship', description: '', hint: null },
      ],
      { ...context, skills },
    );
    const inline = inlineSlashItems(advertised).map((item) => item.name);
    expect(inline).toContain('ship');
    expect(inline).not.toContain('review:ship');
    expect(expandInlineSkills('then /ship or /review:ship', advertised)).toBe(
      'then the "ship" skill or /review:ship',
    );
  });

  it('leaves paths, unknown names and other commands as typed', () => {
    expect(expandInlineSkills('Read /ship.json and /ship.json/settings', items)).toBe(
      'Read /ship.json and /ship.json/settings',
    );
    const text = 'look in /usr/bin and src/ship, then /compact or /shipping';
    expect(expandInlineSkills(text, items)).toBe(text);
    expect(expandInlineSkills('/ship', slashItems(agent, context))).toBe('/ship');
  });
});

describe('slashItems and filtering', () => {
  it('lists our commands first, hides blocked ones and lets ours win a name clash', () => {
    const names = slashItems(agent, context).map((item) => `${item.source}:${item.name}`);
    expect(names).toEqual([
      'client:fresh',
      'client:model',
      'client:effort',
      'client:plan',
      'client:review',
      'client:mcp',
      'agent:compact',
      'agent:status',
      'agent:rename',
    ]);
    const hidden = slashItems(agent, { ...context, hidden: new Set(['fresh'] as const) });
    expect(hidden.map((item) => item.name)).not.toContain('fresh');
  });

  it('ranks name prefixes before matches in the name or description', () => {
    const items = slashItems(agent, context);
    expect(filterSlashItems(items, 'st').map((item) => item.name)).toEqual([
      'status',
      'fresh',
      'plan',
    ]);
    const withE = filterSlashItems(items, 'e');
    expect(withE[0]?.name).toBe('effort');
    expect(withE.length).toBeGreaterThan(1);
    expect(
      withE.every((item) => `${item.name} ${item.description}`.toLowerCase().includes('e')),
    ).toBe(true);
    expect(filterSlashItems(items, 'usage').map((item) => item.name)).toEqual(['status']);
    expect(filterSlashItems(items, 'zzz')).toEqual([]);
  });
});

describe('typed commands', () => {
  it('parses names and arguments', () => {
    expect(parseSlash('/plan  add a login page ')).toEqual({
      name: 'plan',
      args: 'add a login page',
    });
    expect(parseSlash('/fresh')).toEqual({ name: 'fresh', args: '' });
    expect(parseSlash('hello /plan')).toBeNull();
  });

  it('recognizes our commands and blocks harness-owned agent commands', () => {
    expect(clientCommand(parseSlash('/Review the parser'))).toBe('review');
    expect(clientCommand(parseSlash('/compact'))).toBeNull();
    expect(blockedMessage(parseSlash('/logout'))).toBe(
      '/logout is blocked: sign-in is managed in Settings.',
    );
    expect(blockedMessage(parseSlash('/permissions'))).toMatch(/is blocked/);
    expect(blockedMessage(parseSlash('/compact'))).toBeNull();
  });

  it('turns /plan and /review into plain requests, never raw commands', () => {
    expect(planPrompt('add search')).toBe('/plan add search');
    expect(reviewPrompt('')).toBe('Review the changes in this chat and give me a second opinion.');
    expect(reviewPrompt('the parser').startsWith('/')).toBe(false);
  });
});

describe('helper text', () => {
  it('gives every command a description, a hint where it takes one, and a detail line', () => {
    const items = slashItems(agent, {
      agentName: 'Codex',
      effortHint: effortHint([{ id: 'default' }, { id: 'low' }, { id: 'high' }]),
    });
    const byName = new Map(items.map((item) => [item.name, item]));
    expect(byName.get('fresh')?.description).toBe(
      'Start a new agent session for this chat (drops the resumed context)',
    );
    expect(byName.get('effort')?.hint).toBe('low|high');
    expect(byName.get('rename')).toMatchObject({
      description: 'No description from Codex',
      detail:
        "Usage: /rename <new name>. Runs in Codex's session, and only when this chat continues it.",
    });
    for (const item of items) {
      expect(item.description).not.toBe('');
      expect(item.detail).not.toBe('');
    }
  });

  it('explains typed commands that are blocked or unknown', () => {
    const items = slashItems(agent, context);
    expect(typedCommandNote(parseSlash('/logout now'), items, 'Codex')).toBe(
      '/logout is blocked: sign-in is managed in Settings.',
    );
    expect(typedCommandNote(parseSlash('/deploy'), items, 'Codex')).toBe(
      "/deploy isn't a Spark or Codex command, so it's sent as text.",
    );
    expect(typedCommandNote(parseSlash('/compact'), items, 'Codex')).toBeNull();
    expect(typedCommandNote(parseSlash('/model sonnet'), items, 'Codex')).toBeNull();
    expect(typedCommandNote(parseSlash('/plan x'), items, 'Codex')).toBeNull();
    expect(typedCommandNote(parseSlash('hello'), items, 'Codex')).toBeNull();
  });
});

describe('repo skills', () => {
  const skills = [
    {
      name: 'add-provider',
      description: 'Add a provider',
      path: '.claude/skills/add-provider/SKILL.md',
    },
    { name: 'ship', description: '', path: '.claude/skills/ship/SKILL.md' },
    { name: 'compact', description: 'Shadowed', path: '.claude/skills/compact/SKILL.md' },
    { name: 'deploy', description: 'Plugin copy', path: '.claude/skills/deploy/SKILL.md' },
    { name: 'plan', description: 'Clashes with ours', path: '.claude/skills/plan/SKILL.md' },
    { name: 'ship', description: 'Duplicate', path: '.agents/skills/ship/SKILL.md' },
  ];
  const withPlugin = [...agent, { name: 'repo:deploy', description: 'Deploy', hint: null }];

  it('lists skills after our commands, skipping ones we or the agent already offer', () => {
    const items = slashItems(withPlugin, { ...context, skills });
    const skillNames = items.filter((item) => item.source === 'skill').map((item) => item.name);
    expect(skillNames).toEqual(['add-provider', 'ship']);
    expect(items.map((item) => item.source).indexOf('skill')).toBe(6);
    expect(items.find((item) => item.name === 'ship')).toMatchObject({
      description: 'No description in the skill file',
      detail: expect.stringContaining('.claude/skills/ship/SKILL.md'),
    });
  });

  it('turns a picked skill into a plain request and leaves other text alone', () => {
    const items = slashItems(agent, { ...context, skills });
    expect(skillCommand(parseSlash('/add-provider gemini'), items)).toBe(
      'Use the "add-provider" skill: gemini',
    );
    expect(skillCommand(parseSlash('/Ship'), items)).toBe('Use the "ship" skill.');
    expect(skillCommand(parseSlash('/compact'), items)).toBeNull();
    expect(skillCommand(parseSlash('hello'), items)).toBeNull();
    expect(typedCommandNote(parseSlash('/ship'), items, 'Codex')).toBeNull();
  });
});

describe('user plugin commands', () => {
  const base = {
    marketplace: 'm',
    version: null,
    description: '',
    skills: 0,
    commands: 0,
    agents: 0,
    hooks: [],
    mcpServers: [],
    loadable: true,
    unloadableReason: null,
    fingerprint: 'fp',
    scan: { status: 'clean' as const, findings: [], agentReview: 'off' as const },
    changed: false,
  };
  const plugins = [
    { ...base, key: 'egm@egm', name: 'egm', enabled: true, commandNames: ['egm:egm-review'] },
    { ...base, key: 'off@m', name: 'off', enabled: false, commandNames: ['off:x'] },
    { ...base, key: 'new@m', name: 'new', enabled: true, changed: true, commandNames: ['new:y'] },
    { ...base, key: 'login@m', name: 'login', enabled: true, commandNames: ['login:logout'] },
  ];

  it('offers the commands of plugins that load, before the session lists them', () => {
    const pluginCommands = loadedPluginCommands(plugins);
    expect(pluginCommands).toEqual(['egm:egm-review', 'login:logout']);
    const items = slashItems([], { agentName: 'Claude', pluginCommands });
    expect(items.filter((item) => item.name.includes(':'))).toEqual([
      expect.objectContaining({
        name: 'egm:egm-review',
        description: 'From the egm plugin',
        source: 'agent',
      }),
    ]);
    expect(typedCommandNote(parseSlash('/egm:egm-review'), items, 'Claude')).toBeNull();
    expect(skillCommand(parseSlash('/egm:egm-review spec.md'), items)).toBeNull();
  });

  it('lists a plugin command once when the live session advertises it too', () => {
    const live = [{ name: 'egm:egm-review', description: 'Review a design', hint: null }];
    const items = slashItems(live, { agentName: 'Claude', pluginCommands: ['egm:egm-review'] });
    expect(items.filter((item) => item.name === 'egm:egm-review')).toEqual([
      expect.objectContaining({ description: 'Review a design' }),
    ]);
  });
});
