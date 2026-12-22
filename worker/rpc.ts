import { DbError } from '../shared/query.ts'
import { Db } from './db.ts'
import type { Env } from './env.ts'
import type { Viewer } from './tables.ts'

type Args = Record<string, any>

/** Small jobs the website asks for by name because the plain rules can't cover them. */
export async function rpc(name: string, args: Args, me: Viewer | null, env: Env): Promise<unknown> {
  const db = new Db(env)
  const adminOnly = () => { if (me?.role !== 'admin') throw new DbError('Admins only', 'denied', 403) }

  switch (name) {
    // Who's in a pool, without showing what they paid or their pickup codes.
    case 'kyemp3_pool_members': {
      const { data: pool } = await new Db(env, me).from('pools').select('id').eq('id', args.p_pool).maybeSingle()
      if (!pool) return []
      const { results } = await db.sql(
        `SELECT p.id, p.display_name, p.avatar_url FROM pool_contributions c JOIN profiles p ON p.id = c.user_id
         WHERE c.pool_id = ? AND c.status = 'confirmed' ORDER BY c.created_at`, pool.id).all()
      return results
    }
    case 'kyemp3_pool_has_money':
      return !!await db.sql("SELECT 1 FROM pool_contributions WHERE pool_id = ? AND status IN ('pending', 'confirmed') LIMIT 1", String(args.p_pool)).first()

    case 'kyemp3_set_user_role': {
      adminOnly()
      if (args.p_user_id === me!.id) throw new DbError('You cannot change your own role')
      const { error } = await db.from('profiles').update({ role: args.p_new_role }).eq('id', args.p_user_id)
      if (error) throw error
      return null
    }
    case 'kyemp3_set_verification': {
      adminOnly()
      const { error } = await db.from('profiles').update({
        is_verified: args.p_verified,
        verification_level: args.p_level,
        kyc_status: args.p_kyc_status ?? undefined,
      }).eq('id', args.p_user_id)
      if (error) throw error
      return null
    }
  }
  throw new DbError('Not found', 'missing', 404)
}
