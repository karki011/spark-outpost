import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { EVERYTHING_AVAILABLE } from './availability.ts';
import { SPARK_TOOLS, sparkToolsFor } from './server.ts';

const DOC = new URL('../../../../docs/architecture/SPARK_TOOLS.md', import.meta.url);
const HEADING = '### Who gets which tool';

interface AuditRow {
  chat: string;
  assistant: string;
  why: string;
}

async function auditRows(): Promise<Map<string, AuditRow[]>> {
  const text = await readFile(DOC, 'utf8');
  const section = text.slice(text.indexOf(HEADING)).split('\n## ')[0] ?? '';
  const rows = new Map<string, AuditRow[]>();
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const name = /^`(spark_[a-z_]+)`$/.exec(cells[1] ?? '')?.[1];
    if (!name) continue;
    const row = { chat: cells[2] ?? '', assistant: cells[3] ?? '', why: cells[4] ?? '' };
    rows.set(name, [...(rows.get(name) ?? []), row]);
  }
  return rows;
}

const namesFor = (scope: Parameters<typeof sparkToolsFor>[0]) =>
  new Set(sparkToolsFor(scope, EVERYTHING_AVAILABLE).map((tool) => tool.name));

describe('the audit of Spark tools for a chat’s agent and for Ask Spark', () => {
  it('has one row with a decision for every Spark tool, and none for a tool that is gone', async () => {
    const rows = await auditRows();
    const tools = SPARK_TOOLS.map((tool) => tool.name);
    for (const name of tools) expect(rows.get(name), name).toHaveLength(1);
    expect([...rows.keys()].filter((name) => !tools.includes(name))).toEqual([]);
  });

  it('says what the code does: who is offered each tool with everything connected', async () => {
    const rows = await auditRows();
    const chat = namesFor({});
    const assistant = namesFor({ assistant: true, readOnly: true });
    for (const tool of SPARK_TOOLS) {
      const row = rows.get(tool.name)?.[0];
      expect(row?.chat, `${tool.name} for a chat`).toBe(chat.has(tool.name) ? 'yes' : 'no');
      expect(row?.assistant, `${tool.name} for Ask Spark`).toBe(
        assistant.has(tool.name) ? 'yes' : 'no',
      );
    }
  });

  it('gives a reason wherever the two differ', async () => {
    const rows = await auditRows();
    for (const [name, [row]] of rows) {
      if (row && row.chat !== row.assistant) expect(row.why.length, name).toBeGreaterThan(20);
    }
  });
});
