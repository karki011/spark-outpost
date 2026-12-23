import { parse, type Expr } from 'pgsql-ast-parser';
import { SparkToolError } from '../tool.ts';

const operators = new Set([
  '=',
  '<>',
  '!=',
  '<',
  '>',
  '<=',
  '>=',
  'AND',
  'OR',
  '+',
  '-',
  '*',
  '/',
  'LIKE',
  'ILIKE',
]);
const tests = new Set(['IS NULL', 'IS NOT NULL', 'IS TRUE', 'IS FALSE']);
export const functions = [
  'count',
  'sum',
  'avg',
  'min',
  'max',
  'round',
  'coalesce',
  'date_trunc',
  'now',
  'lower',
  'upper',
];
const joins = new Set(['INNER JOIN', 'LEFT JOIN']);

function invalid(): never {
  throw new SparkToolError(
    'Use one SELECT over spark_db_schema tables with supported columns, joins and functions.',
  );
}

function identifier(name: string) {
  if (
    !/^[a-z][a-z0-9_]{0,62}$/i.test(name) ||
    ['constructor', 'prototype', '__proto__'].includes(name)
  )
    invalid();
  return '"' + name + '"';
}

function integer(expr: Expr | null | undefined, fallback: number) {
  if (!expr) return fallback;
  if (expr.type !== 'integer' || !Number.isSafeInteger(expr.value) || expr.value < 0) invalid();
  return expr.value;
}

export function compileAudit(sql: string, workspace: string, tables: readonly string[]) {
  if (sql.length > 2048 || (sql.match(/\(/g)?.length ?? 0) > 32) invalid();
  let statements;
  try {
    statements = parse(sql);
  } catch {
    invalid();
  }
  const [select] = statements;
  if (
    statements.length !== 1 ||
    select?.type !== 'select' ||
    !select.from?.length ||
    select.from.length > 4 ||
    !select.columns?.length ||
    select.columns.length > 20 ||
    select.for ||
    select.skip ||
    Array.isArray(select.distinct)
  )
    invalid();

  const values: string[] = [workspace];
  function render(expr: Expr): string {
    switch (expr.type) {
      case 'ref': {
        if (expr.table?.schema !== undefined) invalid();
        const prefix = expr.table ? identifier(expr.table.name) + '.' : '';
        return prefix + (expr.name === '*' ? '*' : identifier(expr.name));
      }
      case 'string':
        values.push(expr.value);
        return '$' + values.length;
      case 'integer':
      case 'numeric':
        if (!Number.isFinite(expr.value) || Math.abs(expr.value) > Number.MAX_SAFE_INTEGER)
          invalid();
        return String(expr.value);
      case 'boolean':
        return expr.value ? 'TRUE' : 'FALSE';
      case 'null':
        return 'NULL';
      case 'binary':
        if (expr.opSchema !== undefined || !operators.has(expr.op)) invalid();
        return `(${render(expr.left)} ${expr.op} ${render(expr.right)})`;
      case 'unary':
        if (expr.opSchema !== undefined || !tests.has(expr.op)) invalid();
        return `(${render(expr.operand)} ${expr.op})`;
      case 'call': {
        const fn = expr.function.name;
        if (
          expr.function.schema !== undefined ||
          !functions.includes(fn) ||
          expr.orderBy ||
          expr.filter ||
          expr.over ||
          expr.withinGroup
        )
          invalid();
        const args = expr.args.map(render).join(', ');
        return fn + '(' + (expr.distinct === 'distinct' ? 'DISTINCT ' : '') + args + ')';
      }
      default:
        return invalid();
    }
  }
  const columns = select.columns.map(
    ({ expr, alias }) => render(expr) + (alias ? ' AS ' + identifier(alias.name) : ''),
  );
  const from = select.from.map((source, index) => {
    if (
      source.type !== 'table' ||
      source.name.schema !== undefined ||
      source.lateral ||
      source.name.columnNames ||
      !tables.includes(source.name.name)
    )
      invalid();
    const { name, join } = source;
    const table = identifier(name.name) + (name.alias ? ' AS ' + identifier(name.alias) : '');
    if (index === 0 && !join) return table;
    if (!join?.on || !joins.has(join.type)) invalid();
    return join.type + ' ' + table + ' ON ' + render(join.on);
  });
  let text =
    'SELECT ' +
    (select.distinct === 'distinct' ? 'DISTINCT ' : '') +
    columns.join(', ') +
    ' FROM ' +
    from.join(' ');
  if (select.where) text += ' WHERE ' + render(select.where);
  if (select.groupBy) text += ' GROUP BY ' + select.groupBy.map(render).join(', ');
  if (select.having) text += ' HAVING ' + render(select.having);
  if (select.orderBy)
    text +=
      ' ORDER BY ' +
      select.orderBy
        .map(
          ({ by, order, nulls }) =>
            render(by) +
            (order === 'DESC' ? ' DESC' : ' ASC') +
            (nulls ? (nulls === 'FIRST' ? ' NULLS FIRST' : ' NULLS LAST') : ''),
        )
        .join(', ');
  const limit = Math.min(integer(select.limit?.limit, 50), 50);
  const offset = integer(select.limit?.offset, 0);
  if (!limit) invalid();
  return { text: text + ` LIMIT ${limit + 1} OFFSET ${offset}`, values, limit, offset };
}
