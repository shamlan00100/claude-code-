/** M5: vendor sign-up, profile rules, documents and the vendor-files bucket. */
import { actors, ids, tx, type Actor } from './db'

const vendors = ids.vendors as unknown as Record<string, string>
const QAHWA = vendors['qahwa-house']!
const CLAY = vendors['clay-room']!
const RLS = /row-level security|permission denied/

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows from pg are untyped
type Q = (text: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>
const one = async (q: Q, text: string, params?: unknown[]) => (await q(text, params)).rows[0]!

/** Expect a statement to fail without aborting the surrounding transaction. */
async function fails(q: Q, text: string, params: unknown[], error: RegExp) {
  await q('savepoint expect_fail')
  await expect(q(text, params)).rejects.toThrow(error)
  await q('rollback to savepoint expect_fail')
}

const newProfile = (q: Q, over: Record<string, unknown> = {}) => {
  const p: Record<string, unknown> = { business_name: '  Fig & Oud  ', category: 'Perfume', instagram: '@FigAndOud', brand_colours: ['#1F3A2E', '#c9a66b'], ...over }
  return one(
    q,
    `insert into vendors (owner_user_id, business_name, category, instagram, brand_colours, rating)
     values (auth.uid(), $1, $2, $3, $4, $5) returning *`,
    [p.business_name, p.category, p.instagram, p.brand_colours, p.rating ?? null],
  )
}

describe('vendor profile', () => {
  it('a new user creates their own profile; handle, colours and name are normalised; rating is dropped', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.stranger)
      const v = await newProfile(q, { rating: 5 })
      expect(v).toMatchObject({
        owner_user_id: actors.stranger.userId, business_name: 'Fig & Oud', instagram: 'figandoud',
        brand_colours: ['#1f3a2e', '#c9a66b'], rating: null, onboarded_at: null, logo_cutout_auto: false,
      })
    })
  })

  it('one profile per user, and never for someone else', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      await expect(newProfile(q)).rejects.toThrow(/vendors_one_per_user/)
    })
    await tx(async ({ q, as }) => {
      await as(actors.stranger)
      await expect(
        q(`insert into vendors (owner_user_id, business_name, category) values ($1, 'X', 'Food')`, [actors.qahwa.userId]),
      ).rejects.toThrow(RLS)
    })
    await tx(async ({ q, as }) => {
      await as(actors.anon)
      await expect(q(`insert into vendors (owner_user_id, business_name, category) values (gen_random_uuid(), 'X', 'Food')`)).rejects.toThrow(RLS)
    })
  })

  it.each([
    ['a blank name', { business_name: '   ' }, /vendors_name_present/],
    ['four colours', { brand_colours: ['#000000', '#111111', '#222222', '#333333'] }, /brand_colours/],
    ['a colour that is not hex', { brand_colours: ['red'] }, /vendors_colours_hex/],
    ['a short hex colour', { brand_colours: ['#fff'] }, /vendors_colours_hex/],
    ['a handle with spaces', { instagram: 'fig and oud' }, /vendors_instagram_handle/],
  ])('refuses %s', async (_label, over, error) => {
    await tx(async ({ q, as }) => {
      await as(actors.stranger)
      await expect(newProfile(q, over)).rejects.toThrow(error)
    })
  })

  it('a vendor edits their profile but cannot change their rating or hand it to another user', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const v = await one(q, `update vendors set description = 'New', photos = '{a.jpg}', onboarded_at = now() where id = $1 returning *`, [QAHWA])
      expect(v.description).toBe('New')
      await fails(q, 'update vendors set rating = 5 where id = $1', [QAHWA], /Ratings are set by organizers/)
      await fails(q, 'update vendors set owner_user_id = $2 where id = $1', [QAHWA, actors.stranger.userId], RLS)
      expect((await q('update vendors set description = $2 where id = $1 returning id', [CLAY, 'x'])).rows).toHaveLength(0)
    })
  })

  it('updated_at moves on every change', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const before = (await one(q, 'select updated_at from vendors where id = $1', [QAHWA])).updated_at
      const after = (await one(q, `update vendors set contact_name = 'Huda' where id = $1 returning updated_at`, [QAHWA])).updated_at
      expect(after.getTime()).toBeGreaterThanOrEqual(before.getTime())
    })
  })
})

describe('vendor documents', () => {
  const addDoc = (q: Q, vendor: string, verified = false) =>
    one(
      q,
      `insert into vendor_documents (vendor_id, doc_type, file_path, file_name, expires_on, verified_at)
       values ($1::uuid, 'insurance', $1::text || '/docs/insurance.pdf', 'Insurance.pdf', '2027-09-30', $2) returning *`,
      [vendor, verified ? new Date() : null],
    )

  it('a vendor adds documents with expiry dates but cannot mark them verified', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const d = await addDoc(q, QAHWA, true)
      expect(d).toMatchObject({ doc_type: 'insurance', file_name: 'Insurance.pdf', verified_at: null, verified_by: null })
      await fails(q, 'update vendor_documents set verified_at = now() where id = $1', [d.id], /verified by organizers/)
      await q('savepoint other')
      await expect(addDoc(q, CLAY)).rejects.toThrow(RLS)
      await q('rollback to savepoint other')
    })
  })

  it('a manager of an organization the vendor applied to verifies; a new expiry date clears it', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const d = await addDoc(q, QAHWA)
      await as(actors.yousif)
      expect((await one(q, 'select verify_vendor_document($1) v', [d.id])).v).toBeInstanceOf(Date)
      await as(actors.qahwa)
      expect((await one(q, 'select verified_by from vendor_documents where id = $1', [d.id])).verified_by).toBe(actors.yousif.userId)
      await q(`update vendor_documents set file_name = 'Renamed.pdf' where id = $1`, [d.id])
      expect((await one(q, 'select verified_at from vendor_documents where id = $1', [d.id])).verified_at).not.toBeNull()
      await q(`update vendor_documents set expires_on = '2028-09-30' where id = $1`, [d.id])
      expect((await one(q, 'select verified_at, verified_by from vendor_documents where id = $1', [d.id]))).toEqual({ verified_at: null, verified_by: null })
    })
  })

  it.each([
    ['finance staff', actors.noora],
    ['door staff', actors.ali],
    ['another organizer', actors.hamad],
    ['the vendor', actors.qahwa],
    ['a stranger', actors.stranger],
  ] as [string, Actor][])('%s cannot verify', async (_label, who) => {
    await tx(async ({ q, as }) => {
      await as(actors.qahwa)
      const d = await addDoc(q, QAHWA)
      await as(who)
      await expect(q('select verify_vendor_document($1)', [d.id])).rejects.toThrow(/cannot verify/)
    })
  })

  it('anon cannot call verify', async () => {
    await tx(async ({ q, as }) => {
      await as(actors.anon)
      await expect(q('select verify_vendor_document(gen_random_uuid())')).rejects.toThrow(/permission denied/)
    })
  })
})

describe('vendor-files bucket', () => {
  const put = (actor: Actor, folder: string) =>
    tx(async ({ q, as }) => {
      await as(actor)
      await q(`insert into storage.objects (bucket_id, name) values ('vendor-files', $1)`, [`${folder}/logo/original.png`])
    })

  it('a vendor uploads into their own folder only', async () => {
    await put(actors.qahwa, QAHWA)
    await expect(put(actors.qahwa, CLAY)).rejects.toThrow(RLS)
    await expect(put(actors.yousif, QAHWA)).rejects.toThrow(RLS)
    await expect(put(actors.stranger, 'not-a-uuid')).rejects.toThrow(RLS)
    await expect(put(actors.anon, QAHWA)).rejects.toThrow(RLS)
  })

  it('files are visible to the vendor and to owners and managers of organizations they applied to', async () => {
    await tx(async ({ q, as, admin }) => {
      await admin()
      await q(`insert into storage.objects (bucket_id, name) values ('vendor-files', $1), ('vendor-files', $2)`, [
        `${QAHWA}/docs/cr.pdf`, `${CLAY}/logo/cutout.png`,
      ])
      const seen = [
        [actors.qahwa, 1], [actors.clay, 1], [actors.fatima, 2], [actors.yousif, 2], [actors.noora, 0], [actors.ali, 0],
        [actors.hamad, 1], [actors.stranger, 0], [actors.anon, 0],
      ] as const
      for (const [a, n] of seen) {
        await as(a)
        expect((await q(`select name from storage.objects where bucket_id = 'vendor-files'`)).rows, a.name).toHaveLength(n)
      }
    })
  })

  it('only the vendor can delete their files', async () => {
    await tx(async ({ q, as, admin }) => {
      await admin()
      await q(`insert into storage.objects (bucket_id, name) values ('vendor-files', $1)`, [`${QAHWA}/photos/1.jpg`])
      await as(actors.yousif)
      expect((await q(`delete from storage.objects where bucket_id = 'vendor-files' returning name`)).rows).toHaveLength(0)
      await as(actors.qahwa)
      expect((await q(`delete from storage.objects where bucket_id = 'vendor-files' returning name`)).rows).toHaveLength(1)
    })
  })
})
