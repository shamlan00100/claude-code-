import pg from 'pg'
import seedIds from '../../supabase/tests/seed-ids.json'

export const ids = seedIds as typeof seedIds & Record<string, unknown>

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? `postgres://postgres@127.0.0.1:${process.env.PGPORT ?? 54329}/booths`,
  max: 4,
})

export type Actor = { name: string; userId: string | null }

export const actors = {
  anon: { name: 'anon', userId: null },
  stranger: { name: 'stranger', userId: ids.users.stranger },
  fatima: { name: 'Lamah owner', userId: ids.users.fatima },
  yousif: { name: 'Lamah manager', userId: ids.users.yousif },
  noora: { name: 'Lamah finance', userId: ids.users.noora },
  ali: { name: 'Lamah door staff', userId: ids.users.ali },
  hamad: { name: 'Khamis owner', userId: ids.users.hamad },
  qahwa: { name: 'vendor Qahwa House', userId: (ids.users as Record<string, string>)['v:qahwa-house']! },
  clay: { name: 'vendor Clay Room', userId: (ids.users as Record<string, string>)['v:clay-room']! },
  brew: { name: 'vendor Brew 973', userId: (ids.users as Record<string, string>)['v:brew-973']! },
} satisfies Record<string, Actor>

type Q = (text: string, params?: unknown[]) => Promise<pg.QueryResult>

/**
 * Run fn in a transaction that is always rolled back.
 * `as(actor)` switches the session to that user exactly as PostgREST would:
 * role anon/authenticated plus request.jwt.claims. `admin()` switches back to the superuser.
 */
export async function tx<T>(fn: (h: { q: Q; as: (a: Actor) => Promise<void>; admin: () => Promise<void> }) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const q: Q = (text, params) => client.query(text, params as unknown[])
    const as = async (a: Actor) => {
      await client.query('reset role')
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(a.userId ? { sub: a.userId, role: 'authenticated' } : { role: 'anon' }),
      ])
      await client.query(a.userId ? 'set local role authenticated' : 'set local role anon')
    }
    const admin = async () => {
      await client.query('reset role')
    }
    return await fn({ q, as, admin })
  } finally {
    await client.query('rollback').catch(() => {})
    client.release()
  }
}

/** Run one query as an actor and return the rows. */
export function queryAs(actor: Actor, text: string, params?: unknown[]) {
  return tx(async ({ q, as }) => {
    await as(actor)
    return (await q(text, params)).rows
  })
}

/** Expect a statement to fail for this actor; returns the error message. */
export async function failsAs(actor: Actor, text: string, params?: unknown[]): Promise<string> {
  try {
    await queryAs(actor, text, params)
  } catch (e) {
    return (e as Error).message
  }
  throw new Error(`Expected "${text}" to fail for ${actor.name}`)
}
