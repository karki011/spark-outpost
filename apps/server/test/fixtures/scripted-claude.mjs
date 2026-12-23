#!/usr/bin/env node
import process from 'node:process';
import { createInterface } from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('2.1.400 (Claude Code)\n');
  process.exit(0);
}

const session_id =
  process.argv[process.argv.indexOf('--session-id') + 1] ?? '00000000-0000-4000-8000-000000000000';
const usage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};
let count = 0;
const send = (message) => {
  count += 1;
  const uuid = `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`;
  process.stdout.write(`${JSON.stringify({ uuid, session_id, ...message })}\n`);
};
const echo = (message) => send({ ...message, isReplay: true });
const say = (text) =>
  send({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      id: `msg_${text}`,
      type: 'message',
      role: 'assistant',
      model: 'claude-test',
      content: [{ type: 'text', text }],
      usage,
    },
  });
const result = (uuids) =>
  send({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 1,
    duration_ms: 1,
    duration_api_ms: 1,
    result: '',
    stop_reason: 'end_turn',
    total_cost_usd: 0.01,
    usage,
    modelUsage: {},
    permission_denials: [],
    origin: { kind: 'human' },
    user_message_uuids: uuids,
  });
const state = (value) => send({ type: 'system', subtype: 'session_state_changed', state: value });

let first = null;
createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  if (message.type === 'control_request') {
    const response = { commands: [], models: [], account: {}, output_style: 'default' };
    process.stdout.write(
      `${JSON.stringify({
        type: 'control_response',
        response: { subtype: 'success', request_id: message.request_id, response },
      })}\n`,
    );
    return;
  }
  if (message.type !== 'user') return;
  if (!first) {
    first = message;
    state('running');
    echo(message);
    say('one');
    return;
  }
  const folded = JSON.stringify(message.message).includes('FOLD');
  if (folded) {
    echo(message);
    say('both');
    result([first.uuid, message.uuid]);
  } else {
    result([first.uuid]);
    echo(message);
    say('two');
    result([message.uuid]);
  }
  state('idle');
});
