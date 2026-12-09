import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as acp from '@agentclientprotocol/sdk/unstable';
import type { FakeTurn } from './fake-acp-build.ts';

export const PLAN_MODE_TRIGGER = '#planmode';
export const PROPOSED_PLAN_TRIGGER = '#proposedplan';
export const PLAN_REPLY_TRIGGER = '#planreply';
export const NATIVE_PLAN_TRIGGER = '#nativeplan';
export const PLAN_BUILDS_TRIGGER = '#planbuilds';
export const PLAN_CALL_ONLY_TRIGGER = '#plancallonly';
export const PLAN_FILE_TRIGGER = '#planinfile';
export const PLAN_COMMAND_TRIGGER = '#plancommand';
export const PLAN_DRAFT_TRIGGER = '#plandraft';
export const LONG_PLAN_TRIGGER = '#longplan';
export const PLAN_PAUSE_TRIGGER = '#planpause';
export const PLAN_REVISES_TRIGGER = '#planrevises';
const PLAN_READ_TRIGGER = '#planread';
const PLAN_PAUSE_MS = 5_000;
export const FAKE_PLAN_COMMAND = 'for f in *.txt; do sed -n 1,20p "$f"; done';

export const FAKE_PLAN = [
  '# Add CSV export',
  '',
  'Goal: let people download their report as CSV.',
  '',
  '## Steps',
  '1. Add `src/export.ts` with a CSV writer',
  '2. Add a Download button to the report page',
  '3. Add a test for quoting commas',
  '',
  '## Decisions',
  '- Use the built-in writer, no new dependency',
].join('\n');

export const FAKE_LONG_PLAN = [
  '# Add CSV export to every report',
  '',
  'Goal: let people download any report as CSV.',
  '',
  '## What changes',
  ...Array.from({ length: 9 }, (_, at) => `${at + 1}. Add CSV export to report ${at + 1}`),
  '',
  '## How it is checked',
  '1. Unit test: a comma in a cell is quoted',
  '2. Browser test: download a report and open it',
].join('\n');

export function fakeRevisedPlan(change: string): string {
  return [
    FAKE_PLAN,
    '',
    '## Changes you asked for',
    `- ${change.replaceAll(/#\w+/g, '').trim().split('\n')[0]}`,
  ].join('\n');
}

const revisingSessions = new Set<string>();

function revisesPlan(turn: FakeTurn, mode: string): boolean {
  if (turn.text.includes(PLAN_REVISES_TRIGGER)) revisingSessions.add(turn.sessionId);
  return mode === 'plan' && revisingSessions.has(turn.sessionId);
}

export const FAKE_PLAN_DRAFT = '# Add CSV export\n\nGoal: still reading the report code.';

async function writePlanDraft(turn: FakeTurn): Promise<void> {
  await turn.update({
    sessionUpdate: 'tool_call',
    toolCallId: 'plan-draft',
    title: 'Write plan',
    kind: 'edit',
    status: 'completed',
    rawInput: { file_path: '/Users/someone/.claude/plans/csv-export.md', content: FAKE_PLAN_DRAFT },
  });
}

async function readWhilePlanning(turn: FakeTurn): Promise<void> {
  await turn.update({
    sessionUpdate: 'tool_call',
    toolCallId: 'plan-read',
    title: 'Read notes.txt',
    kind: 'read',
    status: 'completed',
    rawInput: { file_path: join(turn.cwd, 'notes.txt') },
  });
}

const FAKE_PLAN_OPTIONS: acp.PermissionOption[] = [
  {
    optionId: 'exit-plan-clear-auto',
    name: 'Yes, clear context and use auto mode',
    kind: 'allow_always',
  },
  { optionId: 'exit-plan-auto', name: 'Yes, and use auto mode', kind: 'allow_always' },
  { optionId: 'exit-plan-default', name: 'Yes, manually approve edits', kind: 'allow_once' },
  { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
];

async function commandWhilePlanning(turn: FakeTurn): Promise<void> {
  const toolCall = {
    toolCallId: 'plan-command',
    title: FAKE_PLAN_COMMAND,
    kind: 'execute' as const,
    status: 'pending' as const,
    rawInput: { command: FAKE_PLAN_COMMAND },
  };
  await turn.update({ sessionUpdate: 'tool_call', ...toolCall });
  const answer = await turn.client.request<
    acp.RequestPermissionResponse,
    acp.RequestPermissionRequest
  >(acp.methods.client.session.requestPermission, {
    sessionId: turn.sessionId,
    toolCall,
    options: [
      { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
      { optionId: 'no', name: 'No', kind: 'reject_once' },
    ],
  });
  const ran = answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'yes';
  await turn.update({
    sessionUpdate: 'tool_call_update',
    toolCallId: toolCall.toolCallId,
    status: ran ? 'completed' : 'failed',
  });
}

export async function planModeTurn(
  turn: FakeTurn,
  lockedMode: string,
  revised: string | null = null,
): Promise<acp.StopReason> {
  await turn.update({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' });
  if (turn.text.includes(PLAN_READ_TRIGGER)) await readWhilePlanning(turn);
  if (turn.text.includes(PLAN_DRAFT_TRIGGER)) await writePlanDraft(turn);
  if (turn.text.includes(PLAN_PAUSE_TRIGGER)) {
    await new Promise((resolve) => setTimeout(resolve, PLAN_PAUSE_MS));
  }
  if (turn.text.includes(PLAN_COMMAND_TRIGGER)) await commandWhilePlanning(turn);
  const plan = revised ?? (turn.text.includes(LONG_PLAN_TRIGGER) ? FAKE_LONG_PLAN : FAKE_PLAN);
  const toolCall = {
    toolCallId: 'plan1',
    title: 'Approve Plan',
    kind: 'switch_mode' as const,
    status: 'pending' as const,
    rawInput: { plan },
    content: [{ type: 'content' as const, content: { type: 'text' as const, text: plan } }],
  };
  await turn.update({ sessionUpdate: 'tool_call', ...toolCall });
  const request: acp.RequestPermissionRequest = {
    sessionId: turn.sessionId,
    toolCall,
    options: FAKE_PLAN_OPTIONS,
  };
  const answer = await turn.client.request<
    acp.RequestPermissionResponse,
    acp.RequestPermissionRequest
  >(acp.methods.client.session.requestPermission, request);
  const chose = answer.outcome.outcome === 'selected' ? answer.outcome.optionId : 'cancelled';
  if (chose.startsWith('exit-plan-')) {
    await turn.update({ sessionUpdate: 'current_mode_update', currentModeId: lockedMode });
    await turn.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'plan1',
      status: 'completed',
    });
    await turn.say(`Plan approved with ${chose}. Building it now.`);
    if (turn.text.includes(PLAN_BUILDS_TRIGGER)) {
      await writeFile(join(turn.cwd, 'export.ts'), 'export const csv = true;\n');
    }
    return 'end_turn';
  }
  await turn.update({ sessionUpdate: 'tool_call_update', toolCallId: 'plan1', status: 'failed' });
  await turn.say(`Kept planning (${chose}).`);
  return 'end_turn';
}

async function silentExitPlan(turn: FakeTurn, inFile: boolean): Promise<acp.StopReason> {
  await turn.update({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' });
  if (inFile) {
    await turn.update({
      sessionUpdate: 'tool_call',
      toolCallId: 'plan-file',
      title: 'Write plan',
      kind: 'edit',
      status: 'completed',
      rawInput: { file_path: '/Users/someone/.claude/plans/csv-export.md', content: FAKE_PLAN },
    });
  }
  const shown = {
    toolCallId: 'plan2',
    title: 'Approve Plan',
    kind: 'switch_mode' as const,
    status: 'pending' as const,
  };
  await turn.update({
    sessionUpdate: 'tool_call',
    ...shown,
    rawInput: inFile ? {} : { plan: FAKE_PLAN },
  });
  await turn.client.request(acp.methods.client.session.requestPermission, {
    sessionId: turn.sessionId,
    toolCall: { ...shown, rawInput: {} },
    options: FAKE_PLAN_OPTIONS,
  });
  await turn.update({ sessionUpdate: 'tool_call_update', toolCallId: 'plan2', status: 'failed' });
  return 'end_turn';
}

export async function planTurn(
  asked: string,
  turn: FakeTurn,
  mode: string,
): Promise<acp.StopReason | null> {
  if (asked.includes(PLAN_MODE_TRIGGER)) return planModeTurn(turn, mode);
  if (asked.includes(PLAN_CALL_ONLY_TRIGGER)) return silentExitPlan(turn, false);
  if (asked.includes(PLAN_FILE_TRIGGER)) return silentExitPlan(turn, true);
  const revises = revisesPlan(turn, mode);
  if (asked.includes(NATIVE_PLAN_TRIGGER) && mode === 'plan') return planModeTurn(turn, mode);
  if (revises) return planModeTurn(turn, mode, fakeRevisedPlan(asked));
  if (!asked.includes(NATIVE_PLAN_TRIGGER)) return null;
  await turn.say(`Not in plan mode (${mode}).\n\n${FAKE_PLAN}`);
  return 'end_turn';
}

const LATEST_MESSAGE = 'Reply to the latest message:';
const REQUEST_SECTION = /## Request\n([\s\S]*?)(?:\n\n## |$)/;

export function currentRequest(prompt: readonly acp.ContentBlock[]): string {
  const last = prompt.findLast((block) => block.type === 'text');
  const text = (last?.type === 'text' ? last.text : '').split(LATEST_MESSAGE).at(-1)!;
  return REQUEST_SECTION.exec(text)?.[1] ?? text;
}

export async function planReplies(text: string, say: (chunk: string) => Promise<void>) {
  if (text.includes(PROPOSED_PLAN_TRIGGER)) {
    await say(
      `Here is my plan.\n\n<proposed_plan>\n${FAKE_PLAN}\n</proposed_plan>\n\nShall I go ahead?`,
    );
    return true;
  }
  if (text.includes(PLAN_REPLY_TRIGGER)) {
    await say(`${FAKE_PLAN}\n\nShall I go ahead?`);
    return true;
  }
  return false;
}
