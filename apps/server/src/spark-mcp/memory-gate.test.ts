import { describe, expect, it } from 'vitest';
import { MEMORY_GATE } from './memory-gate.ts';
import { SPARK_TOOLS } from './server.ts';

const SAFE_BECAUSE: Readonly<Record<string, string>> = {
  spark_docs: 'returns the bundled user guide',
  spark_guide: 'returns the curated index built from Spark’s own docs',
  spark_db_schema: 'returns a fixed table list and fixed example statements',
  spark_memory_suggest: 'returns only its own outcome sentence',
  spark_thread_result: 'echoes the outcome the agent passed and a fixed sentence',
  spark_map_note: 'echoes the camp and area the agent named and a fixed sentence',
  spark_pause: 'returns Paused Spark or Resumed Spark',
  spark_link_repo: 'echoes the repo the agent named in a fixed sentence',
  spark_create_spark: 'echoes the name the agent gave and the new Spark’s id',
  spark_add_mcp_server: 'echoes the name, command or URL and value names the agent gave',
  spark_rules_edit: 'echoes the rules the agent asked to add or remove',
  spark_prepare_setup: 'echoes the name and field names the agent gave and fixed next steps',
};

const classed = (wanted: string) =>
  Object.entries(MEMORY_GATE)
    .filter(([, gate]) => gate === wanted)
    .map(([tool]) => tool)
    .sort();

describe('what counts as an outside read for memory suggestions', () => {
  it('classifies every Spark tool, so a new one cannot go unnoticed', () => {
    const registered = SPARK_TOOLS.map((tool) => tool.name).sort();
    expect(Object.keys(MEMORY_GATE).sort()).toEqual(registered);
  });

  it('trusts a tool only with a stated reason', () => {
    expect(classed('safe')).toEqual(Object.keys(SAFE_BECAUSE).sort());
    expect(Object.values(SAFE_BECAUSE).filter((reason) => reason.trim().length < 20)).toEqual([]);
  });

  it('counts the five chat-reading tools unless they read this chat', () => {
    expect(classed('this_chat_or_outside')).toEqual([
      'spark_audit',
      'spark_chat',
      'spark_chat_history',
      'spark_run',
      'spark_task',
    ]);
  });

  it('trusts no tool that marks its result as private work data', () => {
    const marked = SPARK_TOOLS.filter((tool) => tool.privateData).map((tool) => tool.name);
    expect(marked.filter((tool) => MEMORY_GATE[tool] !== 'outside')).toEqual([]);
  });
});
