import { describe, expect, it } from 'vitest';
import { MEMORY_GATE } from './memory-gate.ts';
import { SPARK_TOOLS } from './server.ts';

const SAFE = Object.entries(MEMORY_GATE)
  .filter(([, gate]) => gate === 'safe')
  .map(([tool]) => tool)
  .sort();

describe('what counts as an outside read for memory suggestions', () => {
  it('classifies every Spark tool, so a new one cannot go unnoticed', () => {
    const registered = SPARK_TOOLS.map((tool) => tool.name).sort();
    expect(Object.keys(MEMORY_GATE).sort()).toEqual(registered);
  });

  it('trusts only the tools that return Spark’s own fixed text or nothing read', () => {
    expect(SAFE).toEqual([
      'spark_db_schema',
      'spark_docs',
      'spark_guide',
      'spark_memory_suggest',
      'spark_thread_result',
    ]);
  });

  it('trusts no tool that marks its result as private work data', () => {
    const marked = SPARK_TOOLS.filter((tool) => tool.privateData).map((tool) => tool.name);
    expect(marked.filter((tool) => MEMORY_GATE[tool] !== 'outside')).toEqual([]);
  });
});
