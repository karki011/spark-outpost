import { describe, expect, it } from 'vitest';
import { memoryCommandTo, parseMemoryCommand, type MemoryNames } from './memory-command.ts';
import { memoryLineProblem, MEMORY_LINE_MAX_LENGTH } from './spark-memory.ts';

const JUNIPER = { id: 'j', name: 'Juniper' };
const ATLAS = { id: 'a', name: 'Atlas' };
const MARY = { id: 'm', name: 'Mary Ann' };
const DOTTED = { id: 'd', name: 'Dr. Q-7 (ops)' };
const ZOE = { id: 'z', name: 'Zoë' };
const NAMES: MemoryNames = {
  sparks: [JUNIPER, ATLAS, MARY, DOTTED, ZOE],
  assistantName: 'Nova',
};

const parse = (text: string) => parseMemoryCommand(text, NAMES);

describe('a named remember command', () => {
  it('targets the one Spark addressed before the cue', () => {
    expect(parse('Juniper, remember we ship on Thursdays')).toEqual({
      kind: 'spark',
      spark: JUNIPER,
      text: 'we ship on Thursdays',
    });
    expect(parse('@Juniper remember we ship on Thursdays.')).toEqual({
      kind: 'spark',
      spark: JUNIPER,
      text: 'we ship on Thursdays',
    });
    expect(parse('  juniper:  please remember that   reviews lead with severity  ')).toEqual({
      kind: 'spark',
      spark: JUNIPER,
      text: 'reviews lead with severity',
    });
  });

  it('matches names with spaces, punctuation and Unicode exactly', () => {
    expect(parse('mary  ann, remember tabs')).toMatchObject({ kind: 'spark', spark: MARY });
    expect(parse('@Dr. Q-7 (ops) remember tabs')).toMatchObject({ kind: 'spark', spark: DOTTED });
    expect(parse('Zoë, remember tabs')).toMatchObject({ kind: 'spark', spark: ZOE });
    expect(parse('ZOË remember tabs')).toMatchObject({ kind: 'spark', spark: ZOE });
    expect(parse('Zoe, remember tabs')).toEqual({ kind: 'rejected', reason: 'unknown_name' });
  });

  it('sends the assistant’s configured name to About me', () => {
    expect(parse('Nova, remember I prefer short answers')).toEqual({
      kind: 'about_me',
      text: 'I prefer short answers',
    });
    expect(
      parseMemoryCommand('Nova, remember tabs', { sparks: [JUNIPER], assistantName: null }),
    ).toEqual({ kind: 'rejected', reason: 'unknown_name' });
  });

  it('never treats a name inside the content as a second target', () => {
    expect(parse('Juniper, remember Atlas owns the deploy checklist')).toEqual({
      kind: 'spark',
      spark: JUNIPER,
      text: 'Atlas owns the deploy checklist',
    });
    expect(parse('Juniper, remember @Atlas likes to remember dates')).toMatchObject({
      kind: 'spark',
      spark: JUNIPER,
    });
  });

  it('refuses two addressed Sparks and an unknown name', () => {
    for (const text of [
      'Juniper and Atlas, remember tabs',
      '@Juniper @Atlas remember tabs',
      'Juniper, Atlas: remember tabs',
      'Juniper & Nova, remember tabs',
    ]) {
      expect(parse(text)).toEqual({ kind: 'rejected', reason: 'several_names' });
    }
    expect(parse('Junipr, remember we ship on Thursdays')).toEqual({
      kind: 'rejected',
      reason: 'unknown_name',
    });
    expect(parse('@Junipr remember we ship on Thursdays')).toEqual({
      kind: 'rejected',
      reason: 'unknown_name',
    });
  });

  it('refuses a mixed request and a multiline message', () => {
    expect(parse('Juniper, remember tabs and deploy')).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
    expect(parse('Juniper, remember tabs. Then fix the build')).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
    expect(parse('Juniper, remember tabs\nand spaces')).toEqual({
      kind: 'rejected',
      reason: 'multiline',
    });
  });

  it('leaves questions, tasks and ordinary messages to the chat', () => {
    expect(parse('Juniper, remember what happened yesterday?')).toBeNull();
    expect(parse('Juniper, remember to run the tests')).toBeNull();
    expect(parse('Juniper, remember')).toBeNull();
    expect(parse('Juniper, remember ## Git')).toBeNull();
    expect(parse('Juniper, review this file')).toBeNull();
    expect(parse('@Juniper review what I asked you to remember last week')).toBeNull();
    expect(parse('I can never remember the flag for this')).toBeNull();
    expect(parse('Do you remember Juniper, remember tabs?')).toBeNull();
  });

  it('leaves every About me cue to About me', () => {
    expect(parse('Remember I prefer short answers')).toBeNull();
    expect(parse('I prefer short answers')).toBeNull();
    expect(parse('From now on, remember the changelog matters')).toBeNull();
    expect(parse('please remember that Juniper leads reviews')).toBeNull();
  });
});

describe('a line that can be kept', () => {
  it('names what is wrong with a line', () => {
    expect(memoryLineProblem('  ')).toBe('empty');
    expect(memoryLineProblem('...')).toBe('empty');
    expect(memoryLineProblem('one\ntwo')).toBe('multiline');
    expect(memoryLineProblem('## Git')).toBe('heading');
    expect(memoryLineProblem('a'.repeat(MEMORY_LINE_MAX_LENGTH + 1))).toBe('too_long');
    expect(memoryLineProblem(`${'a'.repeat(MEMORY_LINE_MAX_LENGTH)}.`)).toBeNull();
    expect(memoryLineProblem('We ship on Thursdays')).toBeNull();
  });
});

describe('a command re-addressed by the user’s own pick', () => {
  it('saves the same line for the picked Spark, whatever name was typed', () => {
    expect(memoryCommandTo('Junipr, remember we ship on Thursdays', JUNIPER)).toEqual({
      kind: 'spark',
      spark: JUNIPER,
      text: 'we ship on Thursdays',
    });
    expect(memoryCommandTo('Juniper and Atlas, remember tabs.', ATLAS)).toEqual({
      kind: 'spark',
      spark: ATLAS,
      text: 'tabs',
    });
  });

  it('saves to About me when the user picks it', () => {
    expect(memoryCommandTo('Junipr, remember I prefer short answers', 'about_me')).toEqual({
      kind: 'about_me',
      text: 'I prefer short answers',
    });
  });

  it('keeps the limits of a typed command', () => {
    expect(memoryCommandTo('Junipr, remember tabs and then deploy it', JUNIPER)).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
    expect(memoryCommandTo('Junipr, remember what happened?', JUNIPER)).toBeNull();
    expect(memoryCommandTo('Junipr, hello there', JUNIPER)).toBeNull();
  });
});

describe('a second request joined to a memory command', () => {
  const MIXED = [
    'replies end with ZEBRA-2 and also list the files',
    'tabs and then summarise the diff',
    'tabs, then rename the branch',
    'tabs, also tidy the imports',
    'tabs and please rebase onto main',
    'tabs, and also archive this chat',
    'tabs, and then ping the team',
    'tabs then also reformat the file',
    'tabs; reformat the file',
    'tabs and also please lint',
    'we ship on Thursdays, please draft the notes',
    'we ship on Thursdays, and please draft the notes',
    'tabs and deploy',
    'we ship on Thursdays also please draft the notes',
  ];
  const PLAIN = [
    'we ship on Tuesdays and Thursdays',
    'I like tea and coffee',
    'we also ship on Fridays',
    'Atlas and I pair on reviews',
    'reviews lead with the highest severity finding',
    'summaries stay short and plain',
    'the changelog is updated and linked in every pull request',
    'I read replies on my phone and on the Mac',
    'tests come first, lint second',
    'branch names start with the ticket key and a slash',
    'commit subjects are imperative and under 60 characters',
    'I also prefer bullet points',
    'the team is in Lisbon and Toronto',
    'then-clauses stay on one line',
  ];

  it.each(MIXED)('refuses "%s"', (body) => {
    expect(parse(`Juniper, remember ${body}`)).toEqual({ kind: 'rejected', reason: 'mixed' });
    expect(memoryCommandTo(`Junipr, remember ${body}`, JUNIPER)).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
  });

  it.each(PLAIN)('saves "%s"', (body) => {
    expect(parse(`Juniper, remember ${body}`)).toMatchObject({ kind: 'spark', text: body });
  });
});

describe('a request to act joined to a memory command by a bare and', () => {
  const REQUESTS = [
    'we ship on Thursdays and review this PR',
    'tabs and list the files',
    'tabs and run my tests',
    'tabs and open that file',
    'tabs and fix it',
    'we ship on Thursdays and summarise the diff',
    'tabs and rename this branch',
    'tabs then check the build',
    'we ship on Thursdays and tell them',
    'tabs and ping the team',
    'tabs and draft a reply',
    'tabs and archive these chats',
    'we ship on Thursdays? Review this PR',
    'we ship on Thursdays? review it',
  ];
  const STATEMENTS = [
    'I like tea and coffee',
    'we ship on Tuesdays and Thursdays',
    'I read replies on my phone and on the Mac',
    'the changelog is updated and linked in every pull request',
    'branch names start with the ticket key and a slash',
    'Atlas reviews the API and Juniper writes the notes',
    'the bot lints and formats the code',
    'I like writing tests and keeping the diff small',
    'summaries cover what changed and why it matters',
    'we deploy on Fridays and all the checks must pass',
    'replies are short and never the long form',
    'errors go to Sentry and the logs to Loki',
    'I use tabs and I prefer the short form',
    'pull requests are small and under the 400 line limit',
  ];

  it.each(REQUESTS)('refuses "%s"', (body) => {
    expect(parse(`Juniper, remember ${body}`)).toEqual({ kind: 'rejected', reason: 'mixed' });
    expect(memoryCommandTo(`Junipr, remember ${body}`, JUNIPER)).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
  });

  it.each(STATEMENTS)('saves "%s"', (body) => {
    expect(parse(`Juniper, remember ${body}`)).toMatchObject({ kind: 'spark', text: body });
  });
});

describe('a remember command for this camp', () => {
  const camp = { id: 'c', name: 'storefront' };
  const inCamp = (text: string) => parseMemoryCommand(text, { ...NAMES, camp });

  it.each([
    'For this camp, remember prices are in cents',
    'for this project remember that prices are in cents.',
    'In this camp, please remember prices are in cents',
    'About this project: remember prices are in cents',
  ])('saves “%s” to the chat’s camp', (text) => {
    expect(inCamp(text)).toEqual({ kind: 'camp', camp, text: 'prices are in cents' });
  });

  it('saves nothing when the chat is not in exactly one camp', () => {
    expect(parse('For this camp, remember prices are in cents')).toEqual({
      kind: 'rejected',
      reason: 'no_camp',
    });
  });

  it('refuses a second request and leaves a question to the agent', () => {
    expect(inCamp('For this camp, remember prices are in cents and then deploy it')).toEqual({
      kind: 'rejected',
      reason: 'mixed',
    });
    expect(inCamp('For this camp, remember what we agreed?')).toBeNull();
  });
});
