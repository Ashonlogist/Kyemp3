// The query builder used by both the website and the server.
//
// It only describes a query. The website sends the description to /api/db,
// where the access rules in worker/tables.ts are applied; the server runs its
// own queries straight against D1.

export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'is' | 'ilike'
export type Filter = [column: string, op: FilterOp, value: unknown]

export interface Query {
  table: string
  op: 'select' | 'insert' | 'upsert' | 'update' | 'delete'
  /** Columns to return, with linked rows as `organizer:profiles!organizer_id(id, display_name)`. */
  columns?: string
  filters: Filter[]
  /** Each entry is a group of filters where any one may match. */
  any: Filter[][]
  order: [column: string, ascending: boolean][]
  limit?: number
  values?: Record<string, unknown>[]
  onConflict?: string[]
  ignoreDuplicates?: boolean
  count?: boolean
  head?: boolean
}

export interface QueryError { message: string; code?: string }
// Rows are typed where they're used, as they were with the previous client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface QueryResult { data: any; error: (Error & QueryError) | null; count: number | null }
export type RunQuery = (query: Query) => Promise<{ data: Record<string, unknown>[]; count: number | null }>

export class DbError extends Error {
  constructor(message: string, public code?: string, public status = 400) { super(message) }
}

type Row = Record<string, unknown>

export class QueryBuilder implements PromiseLike<QueryResult> {
  private q: Query
  private rows: 'many' | 'one' | 'maybe' = 'many'

  constructor(private run: RunQuery, table: string) {
    this.q = { table, op: 'select', filters: [], any: [], order: [] }
  }

  select(columns = '*', opts: { count?: 'exact'; head?: boolean } = {}) {
    this.q.columns = columns
    if (opts.count) this.q.count = true
    if (opts.head) this.q.head = true
    return this
  }
  insert(values: Row | Row[]) { return this.write('insert', values) }
  upsert(values: Row | Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }) {
    this.q.onConflict = opts.onConflict.split(',').map(c => c.trim())
    this.q.ignoreDuplicates = opts.ignoreDuplicates
    return this.write('upsert', values)
  }
  update(values: Row) { return this.write('update', values) }
  delete() { this.q.op = 'delete'; return this }

  eq(c: string, v: unknown) { return this.where(c, 'eq', v) }
  neq(c: string, v: unknown) { return this.where(c, 'neq', v) }
  gt(c: string, v: unknown) { return this.where(c, 'gt', v) }
  gte(c: string, v: unknown) { return this.where(c, 'gte', v) }
  lt(c: string, v: unknown) { return this.where(c, 'lt', v) }
  lte(c: string, v: unknown) { return this.where(c, 'lte', v) }
  in(c: string, v: readonly unknown[]) { return this.where(c, 'in', v) }
  is(c: string, v: null) { return this.where(c, 'is', v) }
  /** Contains the text, ignoring case. */
  ilike(c: string, v: string) { return this.where(c, 'ilike', v) }
  or(filters: Filter[]) { this.q.any.push(filters); return this }
  order(c: string, opts: { ascending?: boolean } = {}) { this.q.order.push([c, opts.ascending ?? true]); return this }
  limit(n: number) { this.q.limit = n; return this }
  single() { this.rows = 'one'; return this }
  maybeSingle() { this.rows = 'maybe'; return this }

  then<A = QueryResult, B = never>(
    ok?: ((value: QueryResult) => A | PromiseLike<A>) | null,
    bad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.execute().then(ok, bad)
  }

  private where(c: string, op: FilterOp, v: unknown) { this.q.filters.push([c, op, v]); return this }
  private write(op: Query['op'], values: Row | Row[]) {
    this.q.op = op
    this.q.values = Array.isArray(values) ? values : [values]
    return this
  }
  private async execute(): Promise<QueryResult> {
    try {
      const { data, count } = await this.run(this.q)
      if (this.rows === 'many') return { data: this.q.head ? null : data, error: null, count }
      if (data.length > 1) throw new DbError('Expected one row but found more', 'many_rows')
      if (data.length === 0 && this.rows === 'one') throw new DbError('Not found', 'no_rows')
      return { data: data[0] ?? null, error: null, count }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))
      return { data: null, error: error as Error & QueryError, count: null }
    }
  }
}
