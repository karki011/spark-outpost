import { describe, expect, it } from 'vitest';
import {
  EVERYTHING_AVAILABLE,
  macHowTo,
  unavailableNote,
  type SparkAvailability,
} from './availability.ts';
import { sparkInstructionsFor, sparkToolsFor } from './server.ts';
import { CALENDAR_HOW_TO } from './tools/calendar/offered.ts';

const NOTHING: SparkAvailability = {
  tickets: false,
  pull_requests: false,
  github: false,
  project: false,
  publish: false,
  pull_request_create: false,
  browser: false,
  mac: false,
  chat_messages: false,
  threads: false,
  thread_stop: false,
  thread_result: false,
  calendar_read: false,
  calendar_edit: false,
  meetings: false,
  jira: false,
  confluence: false,
  servicenow: false,
  ticket_create: false,
  rules_edit: false,
  plugins_edit: false,
  crew_read: false,
  crew_edit: false,
  crew_flows: false,
  github_review_post: false,
  memory_suggest: false,
};

const GROUPS: [keyof SparkAvailability, string[]][] = [
  [
    'tickets',
    ['spark_tickets', 'spark_comment_ticket', 'spark_transition_ticket', 'spark_assign_ticket'],
  ],
  [
    'pull_requests',
    ['spark_pull_requests', 'spark_pr', 'spark_pr_follow_up', 'spark_pr_follow_up_round'],
  ],
  ['github', ['spark_github_repos', 'spark_research_repo', 'spark_clone_repo']],
  ['project', ['spark_map', 'spark_map_note', 'spark_find', 'spark_terminal_run']],
  ['publish', ['spark_push']],
  ['pull_request_create', ['spark_pull_request']],
  [
    'browser',
    [
      'spark_browser_open',
      'spark_browser_act',
      'spark_browser_tabs',
      'spark_browser_read',
      'spark_browser_screenshot',
      'spark_browser_logs',
      'spark_browser_devtools',
      'spark_browser_preview',
      'spark_browser_signins',
      'spark_browser_sign_in',
    ],
  ],
  ['chat_messages', ['spark_send_to_chat']],
  ['threads', ['spark_threads']],
  ['thread_stop', ['spark_stop_chat']],
  ['thread_result', ['spark_thread_result']],
  ['memory_suggest', ['spark_memory_suggest']],
  ['ticket_create', ['spark_create_ticket']],
  ['jira', ['spark_jira', 'spark_jira_edit']],
  ['servicenow', ['spark_servicenow', 'spark_servicenow_edit']],
  ['confluence', ['spark_confluence', 'spark_confluence_edit']],
];

const names = (available: SparkAvailability, readOnly = false) =>
  sparkToolsFor({ readOnly }, available).map((tool) => tool.name);

const reviewNames = sparkToolsFor({ reviewRun: true }, EVERYTHING_AVAILABLE).map(
  (tool) => tool.name,
);

const WITHHELD_FROM_ASK_SPARK = [
  'spark_threads',
  'spark_thread_result',
  'spark_memory_suggest',
  'spark_push',
  'spark_pull_request',
  'spark_pr_follow_up',
  'spark_pr_follow_up_round',
  'spark_terminal_run',
  'spark_rules_edit',
  'spark_plugins_edit',
  'spark_browser_sign_in',
  'spark_artifact',
  'spark_map_note',
  'spark_github_review_post',
  'spark_research_repo',
];

describe('which Spark tools a session is offered', () => {
  it.each(GROUPS)('offers the %s tools only when they can be used', (need, tools) => {
    const withGroup = names({ ...NOTHING, [need]: true });
    const without = names({ ...EVERYTHING_AVAILABLE, [need]: false });
    for (const tool of tools) {
      expect(withGroup, tool).toContain(tool);
      expect(without, tool).not.toContain(tool);
    }
    expect(names(EVERYTHING_AVAILABLE).length - without.length).toBe(tools.length);
  });

  it('always offers the tools that say what is connected and how Spark works', () => {
    expect(names(NOTHING)).toEqual(
      expect.arrayContaining([
        'spark_connectors',
        'spark_projects',
        'spark_guide',
        'spark_docs',
        'spark_attention',
        'spark_add_mcp_server',
      ]),
    );
  });

  it('keeps the same tools in the same order for the same answers', () => {
    expect(names(NOTHING)).toEqual(names({ ...NOTHING }));
    const everything = names(EVERYTHING_AVAILABLE);
    expect(names(NOTHING)).toEqual(everything.filter((name) => names(NOTHING).includes(name)));
  });

  it('offers a read-only session no action tools, whatever is connected', () => {
    const offered = sparkToolsFor({ readOnly: true }, EVERYTHING_AVAILABLE);
    expect(offered.some((tool) => tool.acts)).toBe(false);
    expect(offered.map((tool) => tool.name)).toContain('spark_tickets');
    expect(offered.map((tool) => tool.name)).toContain('spark_research_repo');
  });

  it('offers spark_send_to_chat to a chat turn that may message, and never to a read-only one', () => {
    const chat = { ...NOTHING, chat_messages: true };
    expect(names(chat)).toContain('spark_send_to_chat');
    expect(names(chat, true)).not.toContain('spark_send_to_chat');
    expect(names(NOTHING)).not.toContain('spark_send_to_chat');
  });

  it('keeps Ask Spark its own chat tools beside spark_send_to_chat', () => {
    const assistant = sparkToolsFor(
      { assistant: true },
      { ...NOTHING, chat_messages: true, thread_stop: true },
    );
    const assistantNames = assistant.map((tool) => tool.name);
    expect(assistantNames).toEqual(
      expect.arrayContaining(['spark_send_to_chat', 'spark_start_chat', 'spark_stop_chat']),
    );
    expect(names({ ...NOTHING, chat_messages: true })).not.toContain('spark_stop_chat');
    expect(names({ ...NOTHING, chat_messages: true })).not.toContain('spark_start_chat');
  });

  it('offers spark_threads to a chat that may split, never to Ask Spark or a read-only turn', () => {
    const splits = { ...NOTHING, threads: true };
    expect(names(splits)).toContain('spark_threads');
    expect(names(splits, true)).not.toContain('spark_threads');
    expect(names(NOTHING)).not.toContain('spark_threads');
    const assistant = sparkToolsFor({ assistant: true }, EVERYTHING_AVAILABLE);
    expect(assistant.map((tool) => tool.name)).not.toContain('spark_threads');
    const review = sparkToolsFor({ reviewRun: true }, EVERYTHING_AVAILABLE);
    expect(review.map((tool) => tool.name)).not.toContain('spark_threads');
  });

  it('offers spark_stop_chat to a parent for its threads, never in a read-only turn', () => {
    const parent = { ...NOTHING, thread_stop: true };
    expect(names(parent)).toContain('spark_stop_chat');
    expect(names(parent, true)).not.toContain('spark_stop_chat');
    expect(names(parent)).not.toContain('spark_start_chat');
  });

  it('offers Ask Spark the tools that run Spark, whatever its read-only provider mode', () => {
    const offered = sparkToolsFor({ assistant: true, readOnly: true }, EVERYTHING_AVAILABLE);
    expect(offered.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'spark_workflow',
        'spark_crew_edit',
        'spark_link_repo',
        'spark_clone_repo',
        'spark_github_repos',
        'spark_hand_to_spark',
        'spark_create_spark',
        'spark_update_spark',
        'spark_mac_apps',
        'spark_mac_read',
        'spark_mac_act',
      ]),
    );
  });

  it.each(WITHHELD_FROM_ASK_SPARK)('never offers Ask Spark %s', (name) => {
    const offered = sparkToolsFor({ assistant: true, readOnly: true }, EVERYTHING_AVAILABLE);
    expect(offered.map((tool) => tool.name)).not.toContain(name);
    expect(names(EVERYTHING_AVAILABLE).concat(reviewNames)).toContain(name);
  });

  it('offers Ask Spark each group only while its switch or connection allows', () => {
    const assistant = (available: SparkAvailability) =>
      sparkToolsFor({ assistant: true, readOnly: true }, available).map((tool) => tool.name);
    const groups: [keyof SparkAvailability, string[]][] = [
      ['crew_flows', ['spark_workflow']],
      ['crew_edit', ['spark_crew_edit']],
      ['github', ['spark_github_repos', 'spark_clone_repo']],
      ['mac', ['spark_mac_apps', 'spark_mac_read', 'spark_mac_act']],
    ];
    for (const [need, tools] of groups) {
      const without = assistant({ ...EVERYTHING_AVAILABLE, [need]: false });
      for (const tool of tools) {
        expect(assistant({ ...NOTHING, [need]: true }), tool).toContain(tool);
        expect(without, tool).not.toContain(tool);
      }
    }
    expect(assistant(NOTHING)).toContain('spark_link_repo');
  });

  it('advertises current PR stop conditions on reconnect only when scheduling is available', () => {
    const instructions = (
      scope: Parameters<typeof sparkToolsFor>[0],
      available = EVERYTHING_AVAILABLE,
    ) => sparkInstructionsFor(available, sparkToolsFor(scope, available));
    const text = instructions({});
    expect(text).toContain('spark_pr_follow_up_round');
    expect(text).toContain('"until":"both"');
    expect(text).toContain('passing (CI passes)');
    expect(text).toContain('approved (PR approval)');
    expect(text).toContain('always needs confirmation');
    for (const scope of [{ readOnly: true }, { assistant: true }, { reviewRun: true }])
      expect(instructions(scope)).not.toContain('spark_pr_follow_up_round');
    expect(instructions({}, NOTHING)).not.toContain('spark_pr_follow_up_round');
  });

  it('points only a session that has spark_research_repo to it', () => {
    const told = (scope: { assistant?: boolean; readOnly?: boolean }) =>
      sparkInstructionsFor(EVERYTHING_AVAILABLE, sparkToolsFor(scope, EVERYTHING_AVAILABLE));
    expect(told({})).toContain('use spark_research_repo');
    expect(told({ assistant: true, readOnly: true })).not.toContain('spark_research_repo');
  });
});

describe('what a session is told about tools it was not offered', () => {
  it('says how to get each missing group and when it arrives', () => {
    const note = unavailableNote(NOTHING);
    expect(note).toContain(
      'connect Atlassian, Linear or ServiceNow in Settings → Integrations → Connectors',
    );
    expect(note).toContain(
      'GitHub repo tools (connect GitHub in Settings → Integrations → Connectors',
    );
    expect(note).toContain('spark_map and spark_find (link a camp to the chat)');
    expect(note).toContain('next message');
    expect(sparkInstructionsFor(NOTHING)).toContain(note);
  });

  it('names only the groups that are missing, and nothing when all are offered', () => {
    const note = unavailableNote({ ...EVERYTHING_AVAILABLE, tickets: false, browser: false });
    expect(note).toContain('ticket tools');
    expect(note).not.toContain('GitHub');
    expect(note).not.toContain('Browser');
    expect(unavailableNote(EVERYTHING_AVAILABLE)).toBe('');
  });

  it('points to spark_terminal_run for dev servers only when that tool is offered', () => {
    const told = (readOnly: boolean, project: boolean) => {
      const available = { ...EVERYTHING_AVAILABLE, project };
      return sparkInstructionsFor(available, sparkToolsFor({ readOnly }, available));
    };
    expect(told(false, true)).toContain('spark_terminal_run for dev servers and watchers');
    expect(told(true, true)).not.toContain('spark_terminal_run');
    expect(told(false, false)).not.toContain('spark_terminal_run');
  });

  it('uses the exact setting the session reported for a missing tool', () => {
    const note = unavailableNote({
      ...EVERYTHING_AVAILABLE,
      calendar_read: false,
      howTo: { calendar_read: CALENDAR_HOW_TO.read },
    });
    expect(note).toContain(
      'turn on Let agents read my calendar on the Calendar card in Settings → Integrations → Connectors → Calendar',
    );
    expect(note).toContain('never a guess');
    expect(unavailableNote({ ...EVERYTHING_AVAILABLE, calendar_read: false })).toBe('');
  });

  it('says Mac control needs the Mac app when it is on and no Mac app serves the session', () => {
    const how = macHowTo(false, null);
    expect(how).toContain('needs the Spark Outpost Mac app');
    expect(
      unavailableNote({ ...EVERYTHING_AVAILABLE, mac: false, howTo: { mac: how! } }),
    ).toContain('spark_mac_* (Mac control is on, but it needs the Spark Outpost Mac app');
    expect(macHowTo(false, 'off')).toBeUndefined();
    expect(macHowTo(true, null)).toBeUndefined();
    expect(macHowTo(true, 'off')).toContain('Settings → Assistant → Mac control');
  });

  it('mentions the Browser pane only when its tools are offered', () => {
    expect(sparkInstructionsFor(EVERYTHING_AVAILABLE)).toContain('spark_browser_*');
    expect(sparkInstructionsFor(NOTHING)).not.toContain('spark_browser_*');
  });
});
