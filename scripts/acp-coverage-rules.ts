import { z } from 'zod';

export const WHERE_PREFIX = 'apps/server/src/agents/acp/';
export const V2_START_MARKER = '<!-- acp-coverage-v2:start -->';
export const V2_END_MARKER = '<!-- acp-coverage-v2:end -->';

export interface JsonSchema {
  $ref?: string;
  const?: string;
  title?: string;
  properties?: Record<string, JsonSchema>;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  'x-method'?: string;
}

export interface SchemaFile extends JsonSchema {
  $defs: Record<string, JsonSchema>;
  'x-methods'?: Record<string, Record<string, unknown>>;
}

export interface Surface {
  id: string;
  area: string;
}

export interface Entry<Status extends string> {
  status: Status;
  where?: string | undefined;
  note?: string | undefined;
}

export interface Row<Status extends string> extends Surface {
  entry: Entry<Status>;
}

export const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export const whereCell = (where: string | undefined) =>
  where
    ? where
        .split(',')
        .map((path) => `\`${path.trim().replace(WHERE_PREFIX, '')}\``)
        .join(', ')
    : '—';

export function summaryTable<Status extends string>(
  rows: readonly Row<Status>[],
  statuses: readonly Status[],
): string[] {
  const areas = [...new Set(rows.map((row) => row.area))];
  const count = (subset: readonly Row<Status>[], status: Status) =>
    subset.filter((row) => row.entry.status === status).length;
  const line = (label: string, subset: readonly Row<Status>[]) =>
    `| ${label} | ${statuses.map((status) => count(subset, status)).join(' | ')} | ${subset.length} |`;
  return [
    `| Area | ${statuses.join(' | ')} | Total |`,
    `| --- | ${statuses.map(() => '---:').join(' | ')} | ---: |`,
    ...areas.map((area) =>
      line(
        area,
        rows.filter((row) => row.area === area),
      ),
    ),
    line('**Total**', rows),
  ];
}

export const v2Statuses = ['handled', 'translated', 'dropped', 'missing'] as const;
export type V2Status = (typeof v2Statuses)[number];

export const v2StatusFileSchema = z.record(
  z.string(),
  z.object({
    status: z.enum(v2Statuses),
    where: z.string().optional(),
    note: z.string().optional(),
  }),
);
export type V2StatusFile = z.infer<typeof v2StatusFileSchema>;

export type V2Layer = 'stable' | 'unstable';

export interface V2Surface extends Surface {
  layer: V2Layer;
}

const METHOD_AREAS: Record<string, string> = {
  agent: 'Agent methods (client → agent)',
  client: 'Client methods (agent → client)',
  protocol: 'Protocol methods',
  proxy: 'Proxy methods',
};

const V2_UNIONS = [
  {
    area: 'Session updates',
    prefix: 'session-update',
    name: 'SessionUpdate',
    key: 'sessionUpdate',
  },
  { area: 'Session states', prefix: 'session-state', name: 'StateUpdate', key: 'state' },
  { area: 'Stop reasons', prefix: 'stop-reason', name: 'IdleStateUpdate', key: 'stopReason' },
  { area: 'Tool call statuses', prefix: 'tool-call-status', name: 'ToolCallStatus', key: '' },
  { area: 'Background item types', prefix: 'background-item', name: 'BackgroundWork', key: 'type' },
] as const;

function variants(schema: SchemaFile, name: string, key: string): string[] {
  const node = schema.$defs[name];
  if (!node) throw new Error(`The ACP v2 schema has no $defs.${name}`);
  const found = [...(node.anyOf ?? []), ...(node.oneOf ?? [])].flatMap((variant) => {
    const value = key ? variant.properties?.[key]?.const : variant.const;
    if (value) return [value];
    return variant.title === 'other' ? ['other'] : [];
  });
  if (found.length === 0) throw new Error(`$defs.${name} of the ACP v2 schema lists no variants`);
  return found;
}

function methodSurfaces(schema: SchemaFile): Surface[] {
  const sides = schema['x-methods'];
  if (!sides) throw new Error('The ACP v2 schema has no x-methods');
  return Object.entries(sides).flatMap(([side, methods]) =>
    Object.keys(methods).map((method) => ({
      id: `${side}-method:${method}`,
      area: METHOD_AREAS[side] ?? `Methods (${side})`,
    })),
  );
}

function layerSurfaces(schema: SchemaFile): Surface[] {
  return [
    ...methodSurfaces(schema),
    ...V2_UNIONS.flatMap(({ area, prefix, name, key }) =>
      variants(schema, name, key).map((value) => ({ id: `${prefix}:${value}`, area })),
    ),
  ];
}

export function listV2Surfaces(stable: SchemaFile, unstable: SchemaFile): V2Surface[] {
  const settled = layerSurfaces(stable);
  const known = new Set(settled.map((surface) => surface.id));
  const preview = layerSurfaces(unstable).filter((surface) => !known.has(surface.id));
  return [
    ...settled.map((surface) => ({ ...surface, layer: 'stable' as const })),
    ...preview.map((surface) => ({ ...surface, layer: 'unstable' as const })),
  ];
}

export function v2Problems(surfaces: readonly V2Surface[], coverage: V2StatusFile): string[] {
  const known = new Set(surfaces.map((surface) => surface.id));
  const untracked = surfaces
    .filter((surface) => !coverage[surface.id])
    .map((surface) => `No v2 entry for ${surface.id} (${surface.area}, ${surface.layer} schema)`);
  const unknown = Object.keys(coverage)
    .filter((id) => !known.has(id))
    .map((id) => `v2 entry ${id} is in neither v2 schema of the pinned SDK`);
  const unexplained = Object.entries(coverage)
    .filter(([, entry]) => !entry.note?.trim() || entry.note.includes('\n'))
    .map(([id]) => `v2 entry ${id} needs a one-line note`);
  return [...untracked, ...unknown, ...unexplained];
}

interface V2Row extends Row<V2Status> {
  layer: V2Layer;
}

export function v2Rows(surfaces: readonly V2Surface[], coverage: V2StatusFile): V2Row[] {
  return surfaces.flatMap((surface) => {
    const entry = coverage[surface.id];
    return entry ? [{ ...surface, entry }] : [];
  });
}

function v2AreaTables(rows: readonly V2Row[]): string[] {
  const areas = [...new Set(rows.map((row) => row.area))];
  return areas.flatMap((area) => [
    `### v2: ${area}`,
    '',
    '| Item | Schema | Status | Where | Note |',
    '| --- | --- | --- | --- | --- |',
    ...rows
      .filter((row) => row.area === area)
      .map(
        (row) =>
          `| \`${row.id}\` | ${row.layer} | ${row.entry.status} | ${whereCell(row.entry.where)} | ${cell(row.entry.note ?? '')} |`,
      ),
    '',
  ]);
}

export function renderV2Block(rows: readonly V2Row[], sdkVersion: string): string {
  return [
    V2_START_MARKER,
    '',
    `Generated from the v2 schemas in \`@agentclientprotocol/sdk\` ${sdkVersion}.`,
    '',
    '### v2 summary',
    '',
    ...summaryTable(rows, v2Statuses),
    '',
    ...v2AreaTables(rows),
    V2_END_MARKER,
  ].join('\n');
}
