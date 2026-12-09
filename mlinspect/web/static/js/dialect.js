// PostgreSQL -> DuckDB dialect rewriting of the transpiled pipelines.
// Mirrors DuckDBConnector.to_duckdb_dialect / serial_to_sequence (mlinspect/to_sql/dbms_connectors/duckdb_connector.py).

export const COMPAT_MACROS = [
  'CREATE OR REPLACE MACRO array_fill(v, d) AS list_resize([]::INTEGER[], greatest(d[1], 0), v)',
];

export function toDuckDB(sql) {
  return sql
    // PostgreSQL system column ctid -> DuckDB pseudo column rowid
    .replace(/(?<![\w"])ctid(?![\w"])/g, 'rowid')
    .replace(/CREATE MATERIALIZED VIEW/g, 'CREATE TABLE')
    // array || element -> list || list
    .replace(/\|\|\s*1\s*\)/g, '|| [1])')
    .replace(/ROW_NUMBER\(\) OVER\(\) FROM/g, 'ROW_NUMBER() OVER() AS row_number FROM');
}

export function serialToSequence(sql, table) {
  if (!sql.includes('SERIAL PRIMARY KEY')) return [sql];
  const seq = `seq_${table}`;
  return [
    `DROP SEQUENCE IF EXISTS ${seq} CASCADE`,
    `CREATE SEQUENCE ${seq} START 1`,
    sql.replace('SERIAL PRIMARY KEY', `INTEGER DEFAULT nextval('${seq}')`),
  ];
}

/** CREATE VIEW -> CREATE TABLE: materializes every intermediate result. */
export function materialize(sql) {
  return sql.replace(/^\s*CREATE\s+VIEW/i, 'CREATE TABLE');
}

/** The statements loading one input CSV (replicated `scale` times for the scalability experiments). */
export function loadStatements(source, scale) {
  const out = [];
  for (const stmt of source.load_sql) {
    if (/^COPY/i.test(stmt) && scale > 1 && source.scaled_load_sql) {
      out.push(source.scaled_load_sql.replace('{SCALE}', String(scale)));
    } else {
      out.push(...serialToSequence(stmt, source.table).map(toDuckDB));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- execution modes
// The four execution modes of mlinspect-SQL: {views, CTEs} x {lazy, materialized}. The bundle stores the pipeline as
// views (one per operator); the other modes are derived from them. Mirrors mlinspect/web/export.py (keep in sync).
export const MODES = {
  view: { label: 'views', cte: false, materialized: false },
  materialized: { label: 'materialized views', cte: false, materialized: true },
  cte: { label: 'CTEs', cte: true, materialized: false },
  cte_materialized: { label: 'materialized CTEs', cte: true, materialized: true },
};

const VIEW_RE = /^\s*CREATE\s+VIEW\s+([\w"]+)\s+AS\s+([\s\S]*?)\s*;?\s*$/i;

/** `( ... )` stays as it is, anything else is put in parentheses. */
function parenthesized(body) {
  if (body.startsWith('(')) {
    let depth = 0;
    for (let i = 0; i < body.length; i += 1) {
      if (body[i] === '(') depth += 1;
      else if (body[i] === ')') {
        depth -= 1;
        if (depth === 0) return i === body.length - 1 ? body : `(${body})`;
      }
    }
  }
  return `(${body})`;
}

/**
 * CTE modes: every query gets a WITH clause with the operators (former views) it depends on, transitively and in
 * pipeline order; materialized: `name AS MATERIALIZED (...)`, computed once per query (PostgreSQL 12+, DuckDB).
 * `statements`: the CREATE VIEW statements of the pipeline in the target dialect.
 */
export class CteResolver {
  constructor(statements, materialized) {
    this.materialized = materialized;
    this.ctes = statements.map((sql) => {
      const m = sql.match(VIEW_RE);
      if (!m) throw new Error(`not a CREATE VIEW statement: ${sql.slice(0, 80)}`);
      return { name: m[1], body: parenthesized(m[2]) };
    });
    this.patterns = this.ctes.map((c) => new RegExp(`(?<![\\w"])${c.name.replace(/"/g, '')}(?![\\w"])`));
    this.deps = this.ctes.map((c, i) => this.referenced(c.body, i));
  }

  /** Indexes of the CTEs before `limit` that `sql` refers to directly. */
  referenced(sql, limit = this.ctes.length) {
    const out = [];
    for (let j = 0; j < limit; j += 1) if (this.patterns[j].test(sql)) out.push(j);
    return out;
  }

  /** The CTE definition `name AS [MATERIALIZED] (...)` of operator `i`. */
  definition(i) {
    return `${this.ctes[i].name} AS ${this.materialized ? 'MATERIALIZED ' : ''}${this.ctes[i].body}`;
  }

  /** `sql` with the WITH clause of all operators it depends on. */
  wrap(sql) {
    const needed = new Set();
    const todo = this.referenced(sql);
    while (todo.length) {
      const j = todo.pop();
      if (!needed.has(j)) {
        needed.add(j);
        todo.push(...this.deps[j]);
      }
    }
    if (!needed.size) return sql;
    const defs = [...needed].sort((a, b) => a - b).map((j) => this.definition(j)).join(',\n');
    const outer = sql.match(/^\s*WITH\s+/i);
    return outer ? `WITH ${defs},\n${sql.slice(outer[0].length)}` : `WITH ${defs}\n${sql}`;
  }
}
