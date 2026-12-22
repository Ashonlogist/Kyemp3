// Runs the queries described in shared/query.ts against D1.
//
// `new Db(env)` is the server itself and may do anything. `new Db(env, viewer)`
// is somebody using the site, and every query goes through worker/tables.ts.

import { DbError, QueryBuilder, type Filter, type Query } from '../shared/query.ts'
import type { Env } from './env.ts'
import { ACCESS, LINKS, PRIVATE, TABLES, type ColumnType, type TableName, type Viewer } from './tables.ts'

type Row = Record<string, unknown>
type Asker = Viewer | null | 'server'

const MAX_ROWS = 1000
const MAX_TEXT = 20_000

export class Db {
  constructor(public env: Env, private asker: Asker = 'server') {}

  from(table: TableName) { return new QueryBuilder(q => this.run(q), table) }
  /** Hand-written SQL, for the few things the builder can't say. */
  sql(text: string, ...params: unknown[]) { return this.env.DB.prepare(text).bind(...params) }

  async run(q: Query): Promise<{ data: Row[]; count: number | null }> {
    if (!Object.hasOwn(TABLES, q.table)) throw new DbError('Unknown table')
    try {
      if (q.op === 'select') return await this.select(q)
      if (q.op === 'insert' || q.op === 'upsert') return await this.insert(q)
      if (q.op === 'update') return await this.update(q)
      if (q.op === 'delete') return await this.remove(q)
    } catch (err) { throw friendly(err) }
    throw new DbError('Unknown operation')
  }

  // ── Reading ──

  private async select(q: Query) {
    const table = q.table as TableName
    const { columns, links } = parseColumns(table, q.columns ?? '*')
    const params: unknown[] = []
    const picked = new Set([...columns, ...links.map(l => l.column)])
    const list = [...picked].map(c => this.readable(table, c, params)).join(', ')
    const whereParams: unknown[] = []
    const where = this.where(q, this.rule(table, 'read'), whereParams)

    let count: number | null = null
    if (q.count) {
      const row = await this.sql(`SELECT COUNT(*) AS n FROM ${table}${where}`, ...whereParams).first<{ n: number }>()
      count = row?.n ?? 0
      if (q.head) return { data: [], count }
    }

    const order = q.order.map(([c, asc]) => `${this.column(table, c)} ${asc ? 'ASC' : 'DESC'}`)
    const limit = this.asker === 'server' ? q.limit : Math.min(q.limit ?? MAX_ROWS, MAX_ROWS)
    const { results } = await this.sql(
      `SELECT ${list} FROM ${table}${where}${order.length ? ` ORDER BY ${order.join(', ')}` : ''}${limit === undefined ? '' : ` LIMIT ${whole(limit)}`}`,
      ...params, ...whereParams,
    ).all<Row>()
    const rows = results.map(r => decode(table, r))

    await Promise.all(links.map(async link => {
      const ids = [...new Set(rows.map(r => r[link.column]).filter(v => v != null))]
      const found = ids.length === 0 ? [] : (await this.select({
        table: link.table, op: 'select', columns: withId(link.columns), filters: [['id', 'in', ids]], any: [], order: [],
      })).data
      const byId = new Map(found.map(f => [f.id, f]))
      for (const r of rows) r[link.as] = byId.get(r[link.column]) ?? null
    }))
    // Columns only fetched to make the links work.
    for (const link of links) if (!columns.includes(link.column)) for (const r of rows) delete r[link.column]
    return { data: rows, count }
  }

  // ── Writing ──

  private async insert(q: Query) {
    const table = q.table as TableName
    const rows = q.values ?? []
    if (rows.length === 0) return { data: [], count: null }
    if (this.asker !== 'server' && rows.length > 50) throw new DbError('Too many rows at once')

    const ids: string[] = []
    const statements: D1PreparedStatement[] = []
    for (const given of rows) {
      const row = await this.allowedInsert(q, given)
      if ('id' in TABLES[table]) {
        row.id ??= crypto.randomUUID()
        ids.push(row.id as string)
      }
      const names = Object.keys(row)
      let text = `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
      if (q.op === 'upsert') {
        const keys = (q.onConflict ?? []).map(c => known(table, c))
        const rest = names.filter(n => n !== 'id' && !keys.includes(n))
        if ('updated_at' in TABLES[table] && !rest.includes('updated_at')) rest.push('updated_at')
        text += ` ON CONFLICT (${keys.join(', ')}) DO ` + (q.ignoreDuplicates || rest.length === 0
          ? 'NOTHING' : `UPDATE SET ${rest.map(n => `${n} = excluded.${n}`).join(', ')}`)
      }
      statements.push(this.sql(text, ...names.map(n => row[n])))
    }
    // One transaction: either every row is saved or none is.
    await this.env.DB.batch(statements)
    return this.returning(q, ids)
  }

  private async allowedInsert(q: Query, given: Row): Promise<Row> {
    const table = q.table as TableName
    if (this.asker === 'server') return encodeRow(table, given)
    const me = this.asker
    const rule = ACCESS[table].insert
    if (!me) throw new DbError('Please sign in first', 'auth', 401)
    if (!rule || (rule.allow && rule.allow(me) !== true)) throw denied()
    if (q.op === 'upsert' && rule.upsertOn !== q.onConflict?.join(',')) throw denied()

    const forced = rule.set?.(me) ?? {}
    const allowed = rule.columns.split(' ')
    const row: Row = {}
    for (const [c, v] of Object.entries(given)) {
      if (allowed.includes(c)) row[c] = v
      // The site often sends the owner along. It's ours to decide, so skip it,
      // but don't quietly drop anything else.
      else if (!(c in forced) && !['updated_at'].includes(c)) throw new DbError(`You can't set ${c}`, 'denied', 403)
    }
    ACCESS[table].cleanNew?.(row)
    const encoded = encodeRow(table, { ...row, ...forced })
    const check = rule.check?.(me, encoded)
    if (check) {
      const params: unknown[] = []
      const text = fill(check, name => name === 'me' ? me.id : encoded[known(table, name)] ?? null, params)
      const ok = await this.sql(`SELECT (${text}) AS ok`, ...params).first<{ ok: number }>()
      if (!ok?.ok) throw denied()
    }
    return encoded
  }

  private async update(q: Query) {
    const table = q.table as TableName
    const values = encodeRow(table, q.values?.[0] ?? {})
    if (this.asker !== 'server') {
      delete values.updated_at
      ACCESS[table].clean?.(values)
    }
    const names = Object.keys(values)
    if (names.length === 0) throw new DbError('Nothing to change')
    this.needFilter(q)

    let rule: string | boolean = true
    if (this.asker !== 'server') {
      const me = this.asker
      if (!me) throw new DbError('Please sign in first', 'auth', 401)
      const match = ACCESS[table].update?.find(u => u.allow(me) !== false && names.every(n => u.columns.split(' ').includes(n)))
      if (!match) throw denied()
      rule = match.allow(me)
    }
    if ('updated_at' in TABLES[table]) values.updated_at ??= new Date().toISOString()
    const set = Object.keys(values)
    const params = set.map(n => values[n])
    const where = this.where(q, rule, params)
    const key = 'id' in TABLES[table] ? 'id' : '1 AS id'
    const { results } = await this.sql(`UPDATE ${table} SET ${set.map(n => `${n} = ?`).join(', ')}${where} RETURNING ${key}`, ...params).all<{ id: string }>()
    if (results.length === 0) await this.explainNothing(q)
    return this.returning(q, results.map(r => r.id))
  }

  private async remove(q: Query) {
    const table = q.table as TableName
    this.needFilter(q)
    const params: unknown[] = []
    const where = this.where(q, this.rule(table, 'delete'), params)
    const { results } = await this.sql(`DELETE FROM ${table}${where} RETURNING 1 AS gone`, ...params).all()
    if (results.length === 0) await this.explainNothing(q)
    return { data: [], count: null }
  }

  /** Tells "you may not touch that" apart from "there was nothing there". */
  private async explainNothing(q: Query) {
    if (this.asker === 'server') return
    const { count } = await this.select({ ...q, op: 'select', columns: undefined, order: [], count: true, head: true })
    if (count) throw denied()
  }

  private async returning(q: Query, ids: string[]) {
    if (q.columns === undefined || ids.length === 0) return { data: [], count: null }
    return this.select({ table: q.table, op: 'select', columns: q.columns, filters: [['id', 'in', ids]], any: [], order: [] })
  }

  // ── Building SQL ──

  private rule(table: TableName, kind: 'read' | 'delete'): string | boolean {
    if (this.asker === 'server') return true
    return ACCESS[table][kind]?.(this.asker) ?? false
  }

  private needFilter(q: Query) {
    if (q.filters.length === 0) throw new DbError('Say which rows to change')
  }

  private where(q: Query, rule: string | boolean, params: unknown[]): string {
    const table = q.table as TableName
    const parts = q.filters.map(f => this.filter(table, f, params))
    for (const group of q.any) if (group.length) parts.push(`(${group.map(f => this.filter(table, f, params)).join(' OR ')})`)
    if (rule === false) parts.push('0')
    else if (typeof rule === 'string') parts.push(`(${fill(rule, () => (this.asker as Viewer).id, params)})`)
    return parts.length ? ` WHERE ${parts.join(' AND ')}` : ''
  }

  private filter(table: TableName, [name, op, value]: Filter, params: unknown[]): string {
    const c = this.column(table, name)
    const type = TABLES[table][name]
    if (op === 'in') {
      if (!Array.isArray(value)) throw new DbError('Expected a list')
      // As one JSON value, because D1 allows only 100 parameters per query.
      params.push(JSON.stringify(value.map(v => encode(type, v, name))))
      return `${c} IN (SELECT value FROM json_each(?))`
    }
    if (op === 'is') return `${c} IS NULL`
    if (op === 'ilike') {
      // LIKE patterns are capped at 50 bytes on D1; every search here is "contains".
      params.push(String(value).replace(/^%|%$/g, '').toLowerCase())
      return `instr(lower(${c}), ?) > 0`
    }
    const sign = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]
    if (!sign) throw new DbError('Unknown filter')
    if (value === undefined) throw new DbError(`Missing value for ${name}`)
    params.push(encode(type, value, name))
    return `${c} ${sign} ?`
  }

  /** A column to filter or sort by. Hidden ones would leak through guesses. */
  private column(table: TableName, name: string): string {
    known(table, name)
    const hidden = PRIVATE[table]
    if (hidden?.columns.includes(name) && this.asker !== 'server' && !this.sees(table)) throw denied()
    return name
  }

  private readable(table: TableName, name: string, params: unknown[]): string {
    const hidden = PRIVATE[table]
    if (!hidden?.columns.includes(name) || this.asker === 'server' || this.sees(table)) return name
    if (hidden.unless === 'never' || !this.asker) return `NULL AS ${name}`
    params.push(this.asker.id)
    return `CASE WHEN ${hidden.unless} = ? THEN ${name} END AS ${name}`
  }

  private sees(table: TableName) {
    return PRIVATE[table]?.unless !== 'never' && this.asker !== 'server' && (this.asker?.role === 'admin' || this.asker?.role === 'staff')
  }
}

// ── Helpers ──

const denied = () => new DbError("You don't have permission to do that", 'denied', 403)

function known(table: TableName, name: string): string {
  if (!Object.hasOwn(TABLES[table], name)) throw new DbError(`Unknown column ${name}`)
  return name
}

function whole(n: unknown): number {
  if (!Number.isInteger(n) || (n as number) < 0) throw new DbError('Bad limit')
  return n as number
}

/** Swaps each $name in a rule for a bound parameter. */
function fill(rule: string, value: (name: string) => unknown, params: unknown[]): string {
  return rule.replace(/\$(\w+)/g, (_, name: string) => { params.push(value(name)); return '?' })
}

function encodeRow(table: TableName, row: Row): Row {
  const out: Row = {}
  for (const [c, v] of Object.entries(row)) if (v !== undefined) out[known(table, c)] = encode(TABLES[table][c], v, c)
  return out
}

function encode(type: ColumnType, v: unknown, name: string): string | number | null {
  if (v === null) return null
  const wrong = () => new DbError(`That isn't a valid value for ${name.replace(/_/g, ' ')}`)
  switch (type) {
    case 'bool': if (typeof v !== 'boolean') throw wrong(); return v ? 1 : 0
    case 'json': return JSON.stringify(v)
    case 'int': if (!Number.isSafeInteger(v)) throw wrong(); return v as number
    case 'num': if (typeof v !== 'number' || !Number.isFinite(v)) throw wrong(); return v
    case 'time': {
      const t = typeof v === 'string' ? new Date(v) : v
      if (!(t instanceof Date) || isNaN(+t)) throw wrong()
      return t.toISOString()
    }
    case 'text': if (typeof v !== 'string' || v.length > MAX_TEXT) throw wrong(); return v
  }
}

function decode(table: TableName, row: Row): Row {
  for (const c in row) {
    const type = TABLES[table][c]
    if (row[c] === null) continue
    if (type === 'bool') row[c] = row[c] === 1
    else if (type === 'json') row[c] = JSON.parse(row[c] as string)
  }
  return row
}

interface Link { as: string; table: TableName; column: string; columns: string }

const withId = (columns: string) => /(^|,)\s*(\*|id)\s*(,|$)/.test(columns) ? columns : `id, ${columns}`

/** Reads `id, title, organizer:profiles!organizer_id(id, display_name)`. */
function parseColumns(table: TableName, text: string): { columns: string[]; links: Link[] } {
  const parts: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if ((ch === ',' && depth === 0) || i === text.length) { parts.push(text.slice(from, i).trim()); from = i + 1 }
  }
  const columns: string[] = []
  const links: Link[] = []
  for (const part of parts) {
    if (part === '') continue
    if (part === '*') { columns.push(...Object.keys(TABLES[table])); continue }
    const m = part.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\s*\(([\s\S]*)\)$/)
    if (!m) { columns.push(known(table, part)); continue }
    const [, as, target, hint, inner] = m
    const options = Object.entries(LINKS[table] ?? {}).map(([key, to]) => [key.split('>')[0], to] as const).filter(([, to]) => to === target)
    const link = hint ? options.find(([c]) => c === hint) : options.length === 1 ? options[0] : undefined
    if (!link) throw new DbError(`Can't tell how ${table} links to ${target}`)
    links.push({ as: as ?? target, table: link[1], column: link[0], columns: inner })
  }
  return { columns, links }
}

function friendly(err: unknown): Error {
  if (err instanceof DbError) return err
  const text = err instanceof Error ? err.message : String(err)
  if (text.includes('UNIQUE constraint')) return new DbError('That already exists (duplicate)', '23505', 409)
  if (text.includes('FOREIGN KEY constraint')) return new DbError('Something this depends on no longer exists', '23503')
  if (text.includes('CHECK constraint')) return new DbError("One of those values isn't allowed", '23514')
  if (text.includes('NOT NULL constraint')) return new DbError(`Missing ${text.match(/\.(\w+)/)?.[1]?.replace(/_/g, ' ') ?? 'value'}`, '23502')
  console.error('Database error:', text)
  return new DbError('Something went wrong. Please try again.', 'internal', 500)
}
