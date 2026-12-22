import { describe, expect, it } from 'vitest';
import { actionPath, askedToSend, explicitlyAsked, type ActionFacts } from './action-policy.ts';

const facts = (overrides: Partial<ActionFacts>): ActionFacts => ({
  posture: 'asks',
  requested: false,
  ...overrides,
});

describe('actionPath', () => {
  it.each([
    ['auto', 'perform'],
    ['full_access', 'perform'],
    ['asks', 'confirm'],
    ['read_only', 'confirm'],
    ['denies', 'confirm'],
    ['unknown', 'confirm'],
    ['edits', 'confirm'],
  ] as const)('in a %s mode it chooses %s', (posture, path) => {
    expect(actionPath(facts({ posture }))).toBe(path);
  });

  it('performs in Accept edits only when the user asked', () => {
    expect(actionPath(facts({ posture: 'edits', requested: true }))).toBe('perform');
    expect(actionPath(facts({ posture: 'asks', requested: true }))).toBe('confirm');
  });
});

describe('explicitlyAsked', () => {
  it.each([
    ['open_pr', 'open pr', true],
    ['open_pr', 'Open PR', true],
    ['open_pr', 'please create a pull request for this', true],
    ['open_pr', 'what does this PR change?', false],
    ['open_pr', 'fix the filter bug', false],
    ['create_ticket', 'file a bug for the crash', true],
    ['create_ticket', 'look at the ticket', false],
    ['transition_ticket', 'move ENG-12 to done', true],
    ['assign_ticket', 'assign it to me', true],
    ['pr_follow_up', 'open pr', false],
    ['add_mcp_server', 'add the GitHub MCP server', true],
    ['add_mcp_server', 'set up an mcp for Slack', true],
    ['add_mcp_server', 'which MCP servers do I have?', false],
    ['update_mcp_server', 'point the docs MCP server at staging', true],
    ['switch_mcp_server', 'turn off the files mcp for this chat', true],
    ['remove_mcp_server', 'remove the old MCP server', true],
    ['remove_mcp_server', 'add an MCP server', false],
    ['calendar_read', "what's on my calendar tomorrow", true],
    ['calendar_read', 'am I free at 3?', true],
    ['calendar_read', 'fix the calendar view bug', false],
    ['calendar_edit', 'add an event called Spark 1b test tomorrow at 15:00', true],
    ['calendar_edit', 'create "Spark 1b test" tomorrow at 15:00 on Spark Test', true],
    ['calendar_edit', 'move the header 10px to the left', false],
    ['calendar_edit', 'move the standup to 11', false],
    ['calendar_edit', 'move that event to 17:00', true],
    ['calendar_edit', 'delete the meeting', true],
    ['calendar_edit', "what's on my calendar tomorrow", false],
    ['settle_thread', 'Settle the emails thread', true],
    ['settle_thread', 'close both threads please', true],
    ['settle_thread', 'Mark the API thread as done', true],
    ['settle_thread', 'Mark SHOP-12 as done', false],
    ['settle_thread', 'Finish the login form and tell me when done', false],
    ['settle_thread', 'Finish the login thread', false],
    ['settle_thread', 'Close the socket when the chat unmounts', false],
    ['settle_thread', 'Don’t close any threads yet', false],
    ['start_threads', 'Split this into threads', true],
    ['start_threads', 'spin up three sub-tasks for this', true],
    ['start_threads', 'kick off separate chats for the api and the page', true],
    ['start_threads', 'fix the thread tree', false],
    ['start_threads', 'create a chat title helper', false],
    ['stop_thread', 'stop the Orders page thread', true],
    ['stop_thread', 'cancel that chat, it is going the wrong way', true],
    ['stop_thread', 'the chat should stop flickering', false],
    ['send_to_chat', 'tell the billing chat to rebase', true],
    ['send_to_chat', 'ask the other thread for its schema', true],
    ['send_to_chat', 'fix the chat header', false],
  ] as const)('%s for "%s" is %s', (action, request, expected) => {
    expect(explicitlyAsked(action, request)).toBe(expected);
  });
});

describe('askedToSend', () => {
  const title = 'Billing export';

  it.each([
    ['Tell Billing export to rebase on main.', true],
    ['Fix the totals, then ask Billing export which column it reads.', true],
    ['please message billing export that the schema changed', true],
    ['Tell the other chat to rebase on main.', false],
    ['Should I tell Billing export to rebase?', false],
    ['Don’t tell Billing export about this yet.', false],
    ['Never message Billing export.', false],
    ['Billing export is the chat that reads this file.', false],
    ['Tell Billing to rebase.', false],
  ])('for "%s" is %s', (request, expected) => {
    expect(askedToSend(request, title)).toBe(expected);
  });

  it('needs the chat named in the sentence that asks', () => {
    expect(askedToSend('Billing export is busy. Tell it to rebase.', title)).toBe(false);
  });

  it.each([
    'Explain how to use spark_send_to_chat to send Billing export the totals.',
    'Explain why I would want you to send Billing export the logs.',
    'Don’t use tools.spark_send_to_chat to send Billing export the totals.',
    'Should I use spark_send_to_chat to send Billing export the totals?',
    'Should I now tell Billing export to rebase?',
    'He wrote "use spark_send_to_chat to send Billing export the totals".',
  ])('never takes an explanation, a question or quoted text as a request: "%s"', (request) => {
    expect(askedToSend(request, title)).toBe(false);
  });

  it('still takes a plain request to send', () => {
    expect(askedToSend('Tell Billing export to send the totals.', title)).toBe(true);
  });

  const file = 'Create notes.txt containing hello';
  const plain = 'Add function B';

  it.each([
    [`Ask the chat "${file}" what file it changed, and wait for its reply.`, file, true],
    [`Ask the chat "${file}" what file it changed`, file, true],
    [`Ask the chat "${plain}" what file it changed, and wait for its reply.`, plain, true],
    [`Ask the chat "${plain}" what file it changed`, plain, true],
    [`Ask the chat ${plain} what file it changed and report back`, plain, true],
    [`Ask the chat ${plain} what file it changed, and tell me the reply`, plain, true],
    [`Ask ${plain} which file it changed, then wait until it answers.`, plain, true],
    [`Tidy up. Then message ${file} that main moved. Thanks.`, file, true],
    ['Tell Stop the flaky wait loop to rebase.', 'Stop the flaky wait loop', true],
    [`Don't message ${plain}.`, plain, false],
    [`Don’t ask ${file} anything.`, file, false],
    [`Wait before you ask ${plain} what it changed.`, plain, false],
    [`Wait, then ask ${plain} what it changed.`, plain, false],
    [`Ask ${plain} what it changed, but wait for me.`, plain, false],
    [`Ask ${plain} what it changed, and wait for its reply, but not yet.`, plain, false],
    [`Ask ${plain} what it changed once the tests pass, not before.`, plain, false],
    [`Should I ask ${file} what it changed?`, file, false],
    [`The notes.txt file is wrong. Ask the other chat about it.`, file, false],
  ])('for "%s" naming "%s" is %s', (request, named, expected) => {
    expect(askedToSend(request, named)).toBe(expected);
  });

  it('does not let a masked longer title stand in for a chat named like the mask’s words', () => {
    expect(askedToSend('Tell Chat v2 to rebase.', 'Chat', ['Chat v2'])).toBe(false);
    expect(askedToSend('Tell Chat v2 to rebase.', 'other', ['Chat v2'])).toBe(false);
    expect(askedToSend('Tell Chat to rebase.', 'Chat', ['Chat v2'])).toBe(true);
  });

  it.each([
    ['Wait until it responds, then message Billing export the result.', false],
    ['Wait for its reply and then tell Billing export to rebase.', false],
    ['Tell Billing export to rebase and wait for its reply.', true],
    ['Tell Billing export to rebase, then wait until it answers.', true],
  ])('keeps a wait that comes before the send: "%s" is %s', (request, expected) => {
    expect(askedToSend(request, title)).toBe(expected);
  });

  it('does not take a longer chat title for the shorter one inside it', () => {
    const longer = ['Billing export v2'];
    expect(askedToSend('Tell Billing export v2 to rebase.', title, longer)).toBe(false);
    expect(askedToSend('Tell Billing export v2 to rebase.', 'Billing export v2', [])).toBe(true);
    expect(askedToSend('Tell Billing export to rebase.', title, longer)).toBe(true);
    expect(
      askedToSend('Tell Billing export v2 to rebase, and tell Billing export too.', title, longer),
    ).toBe(true);
  });
});

describe('asking to share an artifact', () => {
  it.each([
    'Build the cost dashboard and share it',
    'make an artifact, generate a link and send me a message',
    'Share the report with a passcode',
    'Make a chart of spend and send me the link when it is done',
    'give me a public link',
    'send me the link to the dashboard',
    'Make a dashboard and send me the link to it',
  ])('reads "%s" as a request to share', (request) => {
    expect(explicitlyAsked('share_artifact', request)).toBe(true);
  });

  it.each([
    'Make me a dashboard of deploy failures',
    'Update the chart with last week',
    'What does the shared config do?',
    'Unshare the report',
    'Don\u2019t share the report',
    'Share the link to the staging site',
    'Make a dashboard. Send me the link to it.',
    'Do not share the report',
    "Make a dashboard but don't share it",
    'Make a dashboard, and text me the URL of the staging site',
    'send the team a message with the link to the bug report',
    'send me the link when it is done',
    'share this with the team in Slack',
    'Pull up the deploy report. Share this with the team in Slack',
    'Make a chart of spend. Send me the link when it is done',
  ])('does not read "%s" as a request to share', (request) => {
    expect(explicitlyAsked('share_artifact', request)).toBe(false);
  });
});
