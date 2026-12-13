#!/usr/bin/env node
// Generates supabase/seed.sql: the "Lamah Winter Market" sample from the prototype,
// plus a second organizer (Souq Al Khamis) so cross-organization access can be tested.
// Deterministic: same input, same SQL. Run: node scripts/gen-seed.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { generateLayout } from '../src/features/floor-plan/layout/engine.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ───────── ids ─────────
// Readable, stable UUIDs: <kind>-0000-4000-8000-<n>. Tests import the same constants (seed-ids.json).
const KIND = {
  user: '10000000', org: '20000000', venue: '21000000', event: '22000000', plan: '23000000', section: '24000000',
  booth: '25000000', tier: '26000000', type: '27000000', addon: '28000000', cat: '29000000', landmark: '2a000000',
  vendor: '30000000', doc: '31000000', app: '40000000', choice: '41000000', award: '42000000', invoice: '50000000',
  line: '51000000', payment: '52000000', design: '60000000', render: '61000000', notif: '70000000', zone: '2b000000',
}
const counters = {}
const id = (kind) => {
  counters[kind] = (counters[kind] ?? 0) + 1
  return `${KIND[kind]}-0000-4000-8000-${String(counters[kind]).padStart(12, '0')}`
}

// Wrap values that must be stored as jsonb even though they are JS arrays.
const J = (v) => ({ __json: v })
const q = (v) => {
  if (v === null || v === undefined) return 'null'
  if (v && typeof v === 'object' && '__json' in v) return `'${JSON.stringify(v.__json).replace(/'/g, "''")}'::jsonb`
  if (typeof v === 'number' || typeof v === 'bigint') return String(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (Array.isArray(v)) return `array[${v.map(q).join(',')}]${v.length ? '' : '::text[]'}`
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
  return `'${String(v).replace(/'/g, "''")}'`
}
const sql = []
const rowsOf = {} // every inserted row by table, for the demo snapshot
const insert = (table, rows) => {
  if (!rows.length) return
  ;(rowsOf[table] ??= []).push(...rows)
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  sql.push(
    `insert into ${table} (${cols.join(', ')}) values\n` +
      rows.map((r) => `  (${cols.map((c) => (c in r ? q(r[c]) : 'default')).join(', ')})`).join(',\n') +
      ';\n',
  )
}

const ids = { users: {}, orgs: {}, events: {}, vendors: {}, booths: {} }

// ───────── users ─────────
const users = []
const user = (key, { email = null, phone = null }) => {
  const uid = id('user')
  users.push({ id: uid, aud: 'authenticated', role: 'authenticated', email, phone })
  ids.users[key] = uid
  return uid
}
user('fatima', { email: 'fatima@lamah.test', phone: '97336000001' }) // Lamah owner
user('yousif', { email: 'yousif@lamah.test' }) // Lamah manager
user('noora', { email: 'noora@lamah.test' }) // Lamah finance
user('ali', { email: 'ali@lamah.test' }) // Lamah door staff
user('hamad', { email: 'hamad@khamis.test' }) // Souq Al Khamis owner
user('stranger', { email: 'stranger@example.test' }) // signed in, no role anywhere

// ───────── organizations ─────────
const LAMAH = id('org')
const KHAMIS = id('org')
const UNPUBLISHED = id('org') // a new organizer with nothing published yet
ids.orgs = { lamah: LAMAH, khamis: KHAMIS, unpublished: UNPUBLISHED }
insert('public.organizations', [
  { id: LAMAH, name: 'Lamah Events', slug: 'lamah', cr_number: '154321-1', vat_trn: '220012345600002', invoice_prefix: 'LAM',
    address: 'Office 21, Building 1450, Road 4626, Seef 446, Manama, Bahrain', email: 'billing@lamah.example', phone: '+973 1700 0000',
    bank_details: 'National Bank of Bahrain · IBAN BH00 NBOB 0000 0000 0000 00 · Lamah Events W.L.L.',
    invoice_footer: 'Thank you for exhibiting with Lamah Events. Refunds follow the terms of each event.', payments_mode: 'test' },
  { id: KHAMIS, name: 'Souq Al Khamis Events', slug: 'khamis', cr_number: '160987-1', vat_trn: '220098765400002', invoice_prefix: 'KHM' },
  { id: UNPUBLISHED, name: 'Muharraq Makers', slug: 'muharraq-makers', invoice_prefix: 'MM' },
])
insert('public.org_members', [
  { organization_id: LAMAH, user_id: ids.users.fatima, role: 'owner' },
  { organization_id: LAMAH, user_id: ids.users.yousif, role: 'manager' },
  { organization_id: LAMAH, user_id: ids.users.noora, role: 'finance' },
  { organization_id: LAMAH, user_id: ids.users.ali, role: 'door_staff' },
  { organization_id: KHAMIS, user_id: ids.users.hamad, role: 'owner' },
])

// ───────── Lamah Winter Market (from the prototype) ─────────
// Prototype canvas is 960×664 px at 20 px per metre.
const VENUE = id('venue')
const EVENT = id('event')
const PLAN = id('plan')
ids.events.winter = EVENT
insert('public.venues', [
  {
    id: VENUE, organization_id: LAMAH, name: 'Hall B, Saar Pavilion', address: 'Saar, Bahrain',
    outline: J([[0, 0], [48, 0], [48, 34], [0, 34]]), scale_px_per_m: 20,
  },
])
insert('public.events', [
  {
    id: EVENT, organization_id: LAMAH, venue_id: VENUE, name: 'Lamah Winter Market', slug: 'winter-market-2027',
    description: 'Three nights of local food, coffee, fashion and crafts at Saar Pavilion.',
    starts_on: '2027-01-15', ends_on: '2027-01-17', daily_hours: { open: '16:00', close: '23:00' },
    expected_visitors_per_day: 4000, status: 'open', booking_mode: 'curated',
    application_deadline: '2027-01-04T20:59:59Z', award_date: '2027-01-05T06:00:00Z',
    deposit_pct: 30, deposit_window_hours: 48, balance_due_at: '2027-01-08T20:59:59Z',
    vat_enabled: true, vat_rate_bp: 1000, refund_policy: 'Deposits are refundable until 1 Jan 2027. Balances are non-refundable.',
    max_choices: 3, max_booths_per_vendor: 1, show_vendor_names: true, published_at: '2026-12-01T06:00:00Z',
    form: J([
      { id: 'what', label: 'What will you sell?', kind: 'long', required: true },
      { id: 'instagram', label: 'Instagram handle', kind: 'short', required: false },
      { id: 'power', label: 'How much power do you need?', kind: 'choice', options: ['None', '1 socket', '2 sockets'], required: true },
      { id: 'cooking', label: 'Will you cook on site?', kind: 'yes_no', required: true },
    ]),
    required_documents: ['cr', 'food_licence'],
  },
])
insert('public.floor_plans', [{ id: PLAN, organization_id: LAMAH, venue_id: VENUE, event_id: EVENT, width_m: 48, depth_m: 34 }])

const lm = (kind, label, x, y, w, d) => ({
  id: id('landmark'), organization_id: LAMAH, floor_plan_id: PLAN, kind, label, x, y, width: w, depth: d,
})
insert('public.landmarks', [
  lm('stage', 'Main stage', 11.5, 0.7, 14, 3),
  lm('food_court', 'Food court', 37, 0.7, 10.2, 15.9),
  lm('lounge', 'Majlis lounge', 37, 17.5, 10.2, 7.5),
  lm('restroom', 'Restrooms', 37, 25.8, 4.9, 6.6),
  lm('prayer_room', 'Prayer room', 42.3, 25.8, 4.9, 6.6),
  lm('info_desk', 'Info', 16.3, 25.7, 4.4, 1.5),
  lm('atm', 'ATM', 1, 30.2, 1.8, 2),
  lm('first_aid', 'First aid', 1, 1, 3.2, 1.5),
  lm('exit', 'Exit', 0, 3.2, 0.4, 2.8),
  lm('entrance', 'Entrance', 16.1, 33, 4.8, 1),
  lm('aisle_label', 'Main aisle', 1, 16.6, 0, 0),
  lm('aisle_label', 'Aisle', 1, 8.2, 0, 0),
  lm('aisle_label', 'Entrance plaza', 5.6, 25.2, 0, 0),
])

const ROWS = {
  A: { name: 'Stage front', y: 4.5, front: 's', px: 96, p: 2600 },
  B: { name: 'Island 1 north', y: 9.5, front: 'n', px: 196, p: 2300 },
  C: { name: 'Island 1 south', y: 12.5, front: 's', px: 250, p: 4400 },
  D: { name: 'Island 2 north', y: 18.5, front: 'n', px: 382, p: 4100 },
  E: { name: 'Island 2 south', y: 21.5, front: 's', px: 436, p: 3000 },
  F: { name: 'Entrance wall', y: 29, front: 'n', px: 592, p: 5200 },
}
const PAIR = { B: 'C', C: 'B', D: 'E', E: 'D' }
const sectionIds = {}
insert(
  'public.sections',
  Object.entries(ROWS).map(([letter, r]) => {
    sectionIds[letter] = id('section')
    return { id: sectionIds[letter], organization_id: LAMAH, floor_plan_id: PLAN, letter, name: r.name, colour_key: 'accent-2' }
  }),
)

const T_STD = id('tier'), T_CORNER = id('tier'), T_PRIME = id('tier')
insert('public.tiers', [
  { id: T_STD, organization_id: LAMAH, event_id: EVENT, name: 'Standard', price_fils: 120000, sort: 1 },
  { id: T_CORNER, organization_id: LAMAH, event_id: EVENT, name: 'Corner', price_fils: 160000, sort: 2 },
  { id: T_PRIME, organization_id: LAMAH, event_id: EVENT, name: 'Prime', price_fils: 220000, sort: 3 },
])
const TYPE_STD = id('type'), TYPE_FOOD = id('type')
insert('public.booth_types', [
  { id: TYPE_STD, organization_id: LAMAH, event_id: EVENT, name: '3 × 3 m booth', width_m: 3, depth_m: 3, inclusions: ['1 power socket', 'Name board'], food_ready: false },
  { id: TYPE_FOOD, organization_id: LAMAH, event_id: EVENT, name: '3 × 3 m food booth', width_m: 3, depth_m: 3, inclusions: ['2 power sockets', 'Sink', 'Name board'], food_ready: true },
])

// Same tier rules as the prototype.
const pxX = (r, i) => (r === 'F' ? (i <= 4 ? 70 + (i - 1) * 62 : 432 + (i - 5) * 62) : 125 + (i - 1) * 62)
const mX = (r, i) => (r === 'F' ? (i <= 4 ? 3.5 + (i - 1) * 3 : 21.5 + (i - 5) * 3) : 6 + (i - 1) * 3)
const isCorner = (r, i) => i === 1 || i === 8 || (r === 'F' && (i === 4 || i === 5))
const isPrime = (r, i) => r === 'F' || (isCorner(r, i) && (r === 'C' || r === 'D')) || (r === 'A' && (i === 4 || i === 5))
const tierOf = (r, i) => (isPrime(r, i) ? T_PRIME : isCorner(r, i) ? T_CORNER : T_STD)
const priceOf = (r, i) => (isPrime(r, i) ? 220000 : isCorner(r, i) ? 160000 : 120000)
const tierName = (r, i) => (isPrime(r, i) ? 'Prime' : isCorner(r, i) ? 'Corner' : 'Standard')
const metres = (ax, ay, bx, by) => Math.round((Math.abs(ax - bx) + Math.abs(ay - by)) * 0.05)

const boothRows = []
for (const [r, row] of Object.entries(ROWS)) {
  for (let i = 1; i <= 8; i++) ids.booths[r + i] = id('booth')
}
for (const [r, row] of Object.entries(ROWS)) {
  for (let i = 1; i <= 8; i++) {
    const nb = []
    if (i > 1 && !(r === 'F' && i === 5)) nb.push(ids.booths[r + (i - 1)])
    if (i < 8 && !(r === 'F' && i === 4)) nb.push(ids.booths[r + (i + 1)])
    if (PAIR[r]) nb.push(ids.booths[PAIR[r] + i])
    const cx = pxX(r, i) + 28, cy = row.px + 26
    const food = (r === 'C' || r === 'D') && i >= 3 && i <= 5
    boothRows.push({
      id: ids.booths[r + i], organization_id: LAMAH, floor_plan_id: PLAN, event_id: EVENT, section_id: sectionIds[r],
      number: i, label: r + i, x: mX(r, i), y: row.y, width: 3, depth: 3, front_side: row.front,
      booth_type_id: food ? TYPE_FOOD : TYPE_STD, tier_id: tierOf(r, i), status: 'open',
      is_corner: isCorner(r, i), open_sides: isCorner(r, i) ? 2 : 1, neighbour_ids: nb,
      distances_m: { entrance: metres(cx, cy, 370, 664), stage: metres(cx, cy, 370, 74), food_court: metres(cx, cy, 740, 170) },
      footfall: row.p >= 4000 ? 'high' : row.p >= 2500 ? 'medium' : 'low', suggested_tier_id: tierOf(r, i),
    })
  }
}
// neighbour_ids is uuid[]; emit as text[] then cast.
const insertBooths = (rows) => {
  ;(rowsOf['public.booths'] ??= []).push(...rows)
  sql.push(
    `insert into public.booths (${Object.keys(rows[0]).join(', ')}) values\n` +
      rows
        .map((b) => `  (${Object.entries(b).map(([k, v]) => (k === 'neighbour_ids' ? `${q(v)}::uuid[]` : q(v))).join(', ')})`)
        .join(',\n') +
      ';\n',
  )
}
insertBooths(boothRows)

const ADDONS = [
  ['power', 'Extra power', 15000, 20],
  ['table', 'Table & 2 chairs', 20000, 30],
  ['fascia', 'Branded fascia', 25000, 15],
  ['locker', 'Storage locker', 10000, 10],
]
const addonIds = {}
insert(
  'public.addons',
  ADDONS.map(([k, name, price, stock]) => {
    addonIds[k] = id('addon')
    return { id: addonIds[k], organization_id: LAMAH, event_id: EVENT, name, price_fils: price, stock, stock_used: 0 }
  }),
)
const CATS = { Coffee: 3, Food: 4, Sweets: 4, Fashion: 4, Beauty: 4, Kids: 3, Crafts: 4, Perfume: 2, Spices: 2, Books: 2, Jewelry: 2, Sponsor: null }
insert(
  'public.event_categories',
  Object.entries(CATS).map(([category, cap]) => ({
    id: id('cat'), organization_id: LAMAH, event_id: EVENT, category, cap, clash_rule: category === 'Sponsor' ? 'allow' : 'warn',
  })),
)


// ───────── Lamah Spring Bazaar: a plan generated from a rough brief ─────────
// The organizer only knew "about 1000 sqm, food at the back, fashion on one side,
// accessories on the other, info desk front and centre". The layout engine did the rest.
const BRIEF = {
  room: { areaSqm: 1000, shape: 'square' },
  booth: { width: 3, depth: 3 },
  aisle: 3,
  zones: [
    { name: 'Food', placement: 'back', purpose: 'food', categories: ['Food', 'Coffee', 'Sweets'] },
    { name: 'Fashion', placement: 'left', categories: ['Fashion'] },
    { name: 'Accessories', placement: 'right', categories: ['Jewelry', 'Perfume', 'Beauty'] },
  ],
  landmarks: [{ kind: 'info_desk', label: 'Info', placement: 'front-centre' }],
}
const LAYOUT = generateLayout(BRIEF)
const S_VENUE = id('venue'), S_EVENT = id('event'), S_PLAN = id('plan')
ids.events.spring = S_EVENT
insert('public.venues', [
  {
    id: S_VENUE, organization_id: LAMAH, name: 'Seef Atrium', address: 'Seef, Bahrain',
    outline: J([[0, 0], [LAYOUT.width, 0], [LAYOUT.width, LAYOUT.depth], [0, LAYOUT.depth]]), scale_px_per_m: 20,
  },
])
insert('public.events', [
  {
    id: S_EVENT, organization_id: LAMAH, venue_id: S_VENUE, name: 'Lamah Spring Bazaar', slug: 'spring-bazaar-2027',
    description: 'A weekend of fashion, accessories and street food in the Seef Atrium.',
    starts_on: '2027-03-04', ends_on: '2027-03-06', daily_hours: { open: '10:00', close: '22:00' },
    expected_visitors_per_day: 2500, status: 'open', booking_mode: 'curated',
    application_deadline: '2027-02-10T20:59:59Z', award_date: '2027-02-12T06:00:00Z',
    deposit_pct: 30, deposit_window_hours: 48, balance_due_at: '2027-02-25T20:59:59Z',
    vat_enabled: true, vat_rate_bp: 1000, refund_policy: 'Deposits are refundable until 20 Feb 2027.',
    max_choices: 3, max_booths_per_vendor: 1, show_vendor_names: false, published_at: '2026-12-10T06:00:00Z',
  },
])
insert('public.floor_plans', [
  {
    id: S_PLAN, organization_id: LAMAH, venue_id: S_VENUE, event_id: S_EVENT, width_m: LAYOUT.width, depth_m: LAYOUT.depth,
    area_sqm: BRIEF.room.areaSqm, is_approximate: LAYOUT.approximate, brief: BRIEF,
  },
])
const zoneIds = {}
insert(
  'public.zones',
  LAYOUT.zones.map((z, i) => {
    zoneIds[z.key] = id('zone')
    return {
      id: zoneIds[z.key], organization_id: LAMAH, floor_plan_id: S_PLAN, name: z.name, purpose: z.purpose,
      categories: z.categories, placement: z.placement, x: z.x, y: z.y, width: z.width, depth: z.depth,
      colour_key: z.purpose === 'food' ? 'accent' : 'accent-2', sort: i,
    }
  }),
)
const springSections = {}
insert(
  'public.sections',
  LAYOUT.zones.filter((z) => z.letter).map((z) => {
    springSections[z.letter] = id('section')
    return { id: springSections[z.letter], organization_id: LAMAH, floor_plan_id: S_PLAN, letter: z.letter, name: z.name, colour_key: 'accent-2' }
  }),
)
insert(
  'public.landmarks',
  LAYOUT.landmarks.map((l) => ({
    id: id('landmark'), organization_id: LAMAH, floor_plan_id: S_PLAN, kind: l.kind, label: l.label,
    x: l.x, y: l.y, width: l.width, depth: l.depth,
  })),
)
const S_TIERS = { standard: id('tier'), corner: id('tier'), prime: id('tier') }
const S_PRICE = { standard: 90000, corner: 120000, prime: 160000 }
const S_TIER_NAME = { standard: 'Standard', corner: 'Corner', prime: 'Prime' }
insert(
  'public.tiers',
  Object.entries(S_TIERS).map(([k, tid], i) => ({ id: tid, organization_id: LAMAH, event_id: S_EVENT, name: S_TIER_NAME[k], price_fils: S_PRICE[k], sort: i + 1 })),
)
const S_TYPE = id('type'), S_TYPE_FOOD = id('type')
insert('public.booth_types', [
  { id: S_TYPE, organization_id: LAMAH, event_id: S_EVENT, name: '3 × 3 m booth', width_m: 3, depth_m: 3, inclusions: ['1 power socket', 'Name board'], food_ready: false },
  { id: S_TYPE_FOOD, organization_id: LAMAH, event_id: S_EVENT, name: '3 × 3 m food booth', width_m: 3, depth_m: 3, inclusions: ['2 power sockets', 'Sink', 'Name board'], food_ready: true },
])
const springBooth = {}
for (const b of LAYOUT.booths) springBooth[b.label] = id('booth')
ids.booths.springA1 = springBooth.A1
const springRows = LAYOUT.booths.map((b) => {
  const zone = LAYOUT.zones.find((z) => z.key === b.zoneKey)
  return {
    id: springBooth[b.label], organization_id: LAMAH, floor_plan_id: S_PLAN, event_id: S_EVENT, section_id: springSections[b.letter],
    zone_id: zoneIds[b.zoneKey], number: b.number, label: b.label, x: b.x, y: b.y, width: b.width, depth: b.depth, front_side: b.front,
    booth_type_id: zone.purpose === 'food' ? S_TYPE_FOOD : S_TYPE, tier_id: S_TIERS[b.tier], status: 'open',
    is_corner: b.isCorner, open_sides: b.openSides, neighbour_ids: b.neighbours.map((l) => springBooth[l]),
    distances_m: b.distances, footfall: b.footfall, footfall_score: b.footfallScore, suggested_tier_id: S_TIERS[b.tier],
  }
})
insertBooths(springRows)
insert(
  'public.event_categories',
  Object.entries({ Food: 4, Coffee: 2, Sweets: 2, Fashion: 8, Jewelry: 3, Perfume: 2, Beauty: 3, Crafts: 4, Kids: 3 }).map(([category, cap]) => ({
    id: id('cat'), organization_id: LAMAH, event_id: S_EVENT, category, cap, clash_rule: 'warn',
  })),
)

// ───────── vendors ─────────
const vendorRows = []
const vendor = (key, name, category, extra = {}) => {
  const uid = user(`v:${key}`, { phone: extra.phone ?? `9733600${String(2000 + vendorRows.length).padStart(4, '0')}` })
  const vid = id('vendor')
  ids.vendors[key] = vid
  vendorRows.push({
    id: vid, owner_user_id: uid, business_name: name, category,
    description: extra.description ?? null, instagram: extra.instagram ?? null,
    brand_colours: extra.colours ?? [], rating: extra.rating ?? null, cr_number: extra.cr ?? null,
    contact_name: extra.contact ?? null, onboarded_at: '2026-11-01T08:00:00Z',
  })
  return vid
}

// 22 taken booths, straight from the prototype (the title sponsor holds F4 and F5).
const TAKEN = {
  A1: ['Dar Al Oud', 'Perfume'], A2: ['Saffron & Co.', 'Spices'], A6: ['Bloom Atelier', 'Beauty'], A8: ['Paper Dhow', 'Books'],
  B2: ['Tiny Palms', 'Kids'], B3: ['Little Hands', 'Kids'], B5: ['Nakhla Dates', 'Sweets'], B7: ['Mashrabiya Studio', 'Crafts'],
  C2: ['Karak Corner', 'Coffee'], C4: ['Machboos Bar', 'Food'], C5: ['Halwa Yard', 'Sweets'], C7: ['Abaya Lane', 'Fashion'],
  D2: ['Brew 973', 'Coffee'], D4: ['Sambusa Lab', 'Food'], D6: ['Thread Studio', 'Fashion'], E1: ['Lulu Silver', 'Jewelry'],
  E3: ['Clay Room', 'Crafts'], E5: ['Henna House', 'Beauty'], E7: ['Kite & Co.', 'Kids'], F4: ['Title sponsor', 'Sponsor'],
  F5: ['Title sponsor', 'Sponsor'], F6: ['Rose Water Co.', 'Beauty'],
}
const keyOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
for (const [, [name, cat]] of Object.entries(TAKEN)) {
  if (!ids.vendors[keyOf(name)]) vendor(keyOf(name), name, cat, { rating: 4.5 })
}
// The demo vendor: signs in locally with +973 3612 3456 / 123456 (supabase/config.toml).
vendor('qahwa-house', 'Qahwa House', 'Coffee', {
  phone: '97336123456', description: 'Single-origin Arabic coffee and cardamom karak.', instagram: 'qahwahouse.bh',
  colours: ['#7a4b2a', '#e9d8bf'], cr: '171234-1',
})
const APPLICANTS = [
  ['majlis-bakes', 'Majlis Bakes', 'Sweets'], ['oud-amber', 'Oud & Amber', 'Perfume'], ['pearl-thread', 'Pearl Thread', 'Fashion'],
  ['little-dhow', 'Little Dhow Toys', 'Kids'], ['saj-street', 'Saj Street', 'Food'], ['zaatar-co', 'Zaatar & Co.', 'Food'],
  ['mint-tea-cart', 'Mint Tea Cart', 'Coffee'], ['gahwa-lab', 'Gahwa Lab', 'Coffee'], ['sadu-weaves', 'Sadu Weaves', 'Crafts'],
  ['nour-skincare', 'Nour Skincare', 'Beauty'], ['pistachio-room', 'Pistachio Room', 'Sweets'], ['seef-florals', 'Seef Florals', 'Crafts'],
  ['dilmun-candles', 'Dilmun Candles', 'Crafts'],
]
// Ratings from past markets (null = new to the organizer).
const RATING = { 'majlis-bakes': 4.8, 'oud-amber': 4.2, 'pearl-thread': 4.6, 'saj-street': 3.9, 'zaatar-co': 4.4, 'gahwa-lab': 4.7, 'sadu-weaves': 4.5, 'nour-skincare': 4.1, 'pistachio-room': 4.3 }
for (const [k, n, c] of APPLICANTS) vendor(k, n, c, { rating: RATING[k] ?? null })
vendor('neon-gadgets', 'Neon Gadgets', 'Electronics')
insert('public.vendors', vendorRows)
// users must exist before vendors/org_members — emitted at the top at the end.

insert('public.vendor_documents', [
  { id: id('doc'), vendor_id: ids.vendors['qahwa-house'], doc_type: 'cr', file_name: 'CR certificate.pdf', file_path: `${ids.vendors['qahwa-house']}/docs/cr.pdf`, expires_on: '2027-06-30' },
  { id: id('doc'), vendor_id: ids.vendors['qahwa-house'], doc_type: 'food_licence', file_name: 'Food licence.pdf', file_path: `${ids.vendors['qahwa-house']}/docs/food-licence.pdf`, expires_on: '2027-01-31' },
  { id: id('doc'), vendor_id: ids.vendors['brew-973'], doc_type: 'cr', file_name: 'CR.pdf', file_path: `${ids.vendors['brew-973']}/docs/cr.pdf`, expires_on: '2027-03-31', verified_at: '2026-12-03T08:00:00Z', verified_by: ids.users.yousif },
  { id: id('doc'), vendor_id: ids.vendors['machboos-bar'], doc_type: 'food_licence', file_name: 'Food licence.pdf', file_path: `${ids.vendors['machboos-bar']}/docs/food-licence.pdf`, expires_on: '2026-12-31' },
  // Applicants: most have both documents; Seef Florals has no food licence, Mint Tea Cart's runs out before the market.
  ...APPLICANTS.flatMap(([k], n) => [
    ['cr', 'CR certificate.pdf', '2027-09-30'],
    ...(k === 'seef-florals' ? [] : [['food_licence', 'Food licence.pdf', k === 'mint-tea-cart' ? '2027-01-10' : '2027-08-31']]),
  ].map(([type, file, exp]) => ({
    id: id('doc'), vendor_id: ids.vendors[k], doc_type: type, file_name: file, file_path: `${ids.vendors[k]}/docs/${type}.pdf`, expires_on: exp,
    ...(n % 3 !== 2 ? { verified_at: '2026-12-05T08:00:00Z', verified_by: ids.users.yousif } : {}),
  }))),
])

// ───────── applications, awards, invoices ─────────
const apps = [], choices = [], awards = [], invoices = [], lines = [], payments = [], audit = []
const seqs = { [LAMAH]: 0, [KHAMIS]: 0 }
const PREFIX = { [LAMAH]: 'LAM', [KHAMIS]: 'KHM' }
const vatOf = (fils, bp) => Math.round((fils * bp) / 10000)

function issueDeposit({ org, event, vendorId, appId, awardId, boothLabel, tier, price, issuedAt, dueAt, paidAt }) {
  const sub = Math.round((price * 30) / 100)
  const vat = vatOf(sub, 1000)
  const invId = id('invoice')
  seqs[org] += 1
  invoices.push({
    id: invId, organization_id: org, event_id: event, vendor_id: vendorId, application_id: appId, award_id: awardId,
    kind: 'deposit', seq: seqs[org], number: `${PREFIX[org]}-${String(seqs[org]).padStart(5, '0')}`,
    issued_at: issuedAt, due_at: dueAt, subtotal_fils: sub, vat_fils: vat, total_fils: sub + vat,
    status: paidAt ? 'paid' : 'open', paid_at: paidAt,
  })
  lines.push({
    id: id('line'), invoice_id: invId, position: 1, description: `Deposit 30% · ${tier} booth ${boothLabel}`,
    quantity: 1, unit_price_fils: sub, vat_rate_bp: 1000, subtotal_fils: sub, vat_fils: vat, total_fils: sub + vat,
  })
  if (paidAt) {
    payments.push({
      id: id('payment'), organization_id: org, invoice_id: invId, vendor_id: vendorId, method: 'benefitpay',
      gateway: 'seed', gateway_ref: `seed-${invId.slice(-6)}`, amount_fils: sub + vat, paid_at: paidAt,
    })
  }
  return invId
}

// Once the deposit is paid the booth is confirmed and the balance invoice follows (M8),
// due on the event's balance date. A few vendors have already paid it by bank transfer.
function issueBalance({ org, event, vendorId, appId, awardId, boothLabel, tier, price, issuedAt, dueAt, paidAt }) {
  const deposit = Math.round((price * 30) / 100)
  const sub = price - deposit
  const vat = vatOf(sub, 1000)
  const invId = id('invoice')
  seqs[org] += 1
  invoices.push({
    id: invId, organization_id: org, event_id: event, vendor_id: vendorId, application_id: appId, award_id: awardId,
    kind: 'balance', seq: seqs[org], number: `${PREFIX[org]}-${String(seqs[org]).padStart(5, '0')}`,
    issued_at: issuedAt, due_at: dueAt, subtotal_fils: sub, vat_fils: vat, total_fils: sub + vat,
    status: paidAt ? 'paid' : 'open', paid_at: paidAt,
  })
  lines.push({
    id: id('line'), invoice_id: invId, position: 1, description: `Balance · ${tier} booth ${boothLabel}`,
    quantity: 1, unit_price_fils: sub, vat_rate_bp: 1000, subtotal_fils: sub, vat_fils: vat, total_fils: sub + vat,
  })
  if (paidAt) {
    payments.push({
      id: id('payment'), organization_id: org, invoice_id: invId, vendor_id: vendorId, method: 'bank_transfer',
      gateway: 'manual', gateway_ref: `NBB-${invId.slice(-6).toUpperCase()}`, amount_fils: sub + vat, paid_at: paidAt,
      recorded_by: ids.users.noora,
    })
  }
  return invId
}

// Awarded vendors: one application each (the sponsor's covers two booths).
const appByVendor = {}
let day = 2
for (const [label, [name]] of Object.entries(TAKEN)) {
  const vid = ids.vendors[keyOf(name)]
  let appId = appByVendor[vid]
  if (!appId) {
    appId = id('app')
    appByVendor[vid] = appId
    apps.push({
      id: appId, organization_id: LAMAH, event_id: EVENT, vendor_id: vid, status: 'awarded', answers: {},
      submitted_at: `2026-12-0${Math.min(day, 9)}T09:00:00Z`,
    })
  }
  const rank = choices.filter((c) => c.application_id === appId).length + 1
  choices.push({ id: id('choice'), application_id: appId, booth_id: ids.booths[label], rank, state: 'awarded' })
  const awardId = id('award')
  const awardedAt = `2026-12-0${Math.min(day + 1, 9)}T10:00:00Z`
  awards.push({
    id: awardId, organization_id: LAMAH, event_id: EVENT, booth_id: ids.booths[label], application_id: appId,
    awarded_by: ids.users.yousif, awarded_at: awardedAt, deposit_due_at: `2026-12-${String(Math.min(day + 3, 11)).padStart(2, '0')}T10:00:00Z`, status: 'confirmed',
  })
  const r = label[0], i = Number(label.slice(1))
  issueDeposit({
    org: LAMAH, event: EVENT, vendorId: vid, appId, awardId, boothLabel: label, tier: tierName(r, i), price: priceOf(r, i),
    issuedAt: awardedAt, dueAt: `2026-12-${String(Math.min(day + 3, 11)).padStart(2, '0')}T10:00:00Z`,
    paidAt: `2026-12-${String(Math.min(day + 2, 10)).padStart(2, '0')}T15:30:00Z`,
  })
  const nth = awards.filter((x) => x.event_id === EVENT).length
  issueBalance({
    org: LAMAH, event: EVENT, vendorId: vid, appId, awardId, boothLabel: label, tier: tierName(r, i), price: priceOf(r, i),
    issuedAt: `2026-12-${String(Math.min(day + 2, 10)).padStart(2, '0')}T15:31:00Z`, dueAt: '2027-01-08T20:59:59Z',
    paidAt: nth % 4 === 1 ? '2026-12-12T09:15:00Z' : null,
  })
  audit.push({ organization_id: LAMAH, actor_user_id: ids.users.yousif, action: 'award', entity: 'booth', entity_id: ids.booths[label], data: { label, vendor: name }, at: awardedAt })
  day = day >= 7 ? 2 : day + 1
}

// Open requests — demand per booth as in the prototype.
const REQ = { F1: 6, C1: 5, F8: 4, C8: 3, A4: 3, F7: 3, D8: 2, D1: 2, A5: 2, F2: 2, B1: 1, E8: 1 }
const applicantKeys = ['qahwa-house', ...APPLICANTS.map(([k]) => k)]
const picks = Object.fromEntries(applicantKeys.map((k) => [k, []]))
picks['qahwa-house'] = ['C1', 'F1', 'D1'] // the demo vendor's own ranked choices
const demand = Object.fromEntries(Object.entries(REQ).map(([b, n]) => [b, n - (picks['qahwa-house'].includes(b) ? 1 : 0)]))
let cursor = 1
for (const [booth, n] of Object.entries(demand)) {
  for (let k = 0; k < n; k++) {
    let guard = 0
    while (guard++ < applicantKeys.length) {
      const key = applicantKeys[cursor]
      cursor = cursor % (applicantKeys.length - 1) + 1 // skip index 0 (demo vendor is fixed)
      if (picks[key].length < 3 && !picks[key].includes(booth)) {
        picks[key].push(booth)
        break
      }
    }
  }
}
applicantKeys.forEach((key, n) => {
  if (!picks[key].length) return
  const appId = id('app')
  const vid = ids.vendors[key]
  apps.push({
    id: appId, organization_id: LAMAH, event_id: EVENT, vendor_id: vid, status: 'submitted',
    answers: { why: 'We would love to be part of the Winter Market.' }, submitted_at: `2026-12-${String(1 + (n % 12)).padStart(2, '0')}T12:00:00Z`,
  })
  picks[key].forEach((b, idx) => choices.push({ id: id('choice'), application_id: appId, booth_id: ids.booths[b], rank: idx + 1, state: 'pending' }))
  if (key === 'qahwa-house') ids.demoApplication = appId
})
// A declined request.
apps.push({
  id: id('app'), organization_id: LAMAH, event_id: EVENT, vendor_id: ids.vendors['neon-gadgets'], status: 'declined',
  answers: {}, decline_reason: 'Electronics is not one of the categories for this market.', submitted_at: '2026-12-04T12:00:00Z',
})

// Spring Bazaar: four early awards (names hidden on the public map) and a few open requests.
const springLabelOf = (zoneName, n) => {
  const letter = LAYOUT.zones.find((z) => z.name === zoneName).letter
  return `${letter}${n}`
}
const SPRING_AWARDS = [
  [springLabelOf('Fashion', 1), 'abaya-lane'], [springLabelOf('Accessories', 2), 'lulu-silver'],
  [springLabelOf('Food', 2), 'karak-corner'], [springLabelOf('General', 3), 'henna-house'],
]
for (const [label, key] of SPRING_AWARDS) {
  const b = LAYOUT.booths.find((x) => x.label === label)
  const appId = id('app'), awardId = id('award'), vid = ids.vendors[key]
  apps.push({ id: appId, organization_id: LAMAH, event_id: S_EVENT, vendor_id: vid, status: 'awarded', answers: {}, submitted_at: '2026-12-11T09:00:00Z' })
  choices.push({ id: id('choice'), application_id: appId, booth_id: springBooth[label], rank: 1, state: 'awarded' })
  awards.push({
    id: awardId, organization_id: LAMAH, event_id: S_EVENT, booth_id: springBooth[label], application_id: appId,
    awarded_by: ids.users.yousif, awarded_at: '2026-12-12T10:00:00Z', deposit_due_at: '2026-12-14T10:00:00Z', status: 'pending_payment',
  })
  issueDeposit({
    org: LAMAH, event: S_EVENT, vendorId: vid, appId, awardId, boothLabel: label, tier: S_TIER_NAME[b.tier], price: S_PRICE[b.tier],
    issuedAt: '2026-12-12T10:00:00Z', dueAt: '2026-12-14T10:00:00Z', paidAt: null,
  })
}
const SPRING_REQUESTS = {
  'pearl-thread': [springLabelOf('Fashion', 2), springLabelOf('Fashion', 3)],
  'oud-amber': [springLabelOf('Accessories', 1), springLabelOf('Accessories', 3)],
  'saj-street': [springLabelOf('Food', 1), springLabelOf('Food', 3)],
  'zaatar-co': [springLabelOf('Food', 1)],
  'nour-skincare': [springLabelOf('Accessories', 1), springLabelOf('General', 1)],
}
for (const [key, labels] of Object.entries(SPRING_REQUESTS)) {
  const appId = id('app')
  apps.push({ id: appId, organization_id: LAMAH, event_id: S_EVENT, vendor_id: ids.vendors[key], status: 'submitted', answers: {}, submitted_at: '2026-12-12T12:00:00Z' })
  labels.forEach((l, i) => choices.push({ id: id('choice'), application_id: appId, booth_id: springBooth[l], rank: i + 1, state: 'pending' }))
}

// ───────── Souq Al Khamis (organizer B) ─────────
const K_VENUE = id('venue'), K_EVENT = id('event'), K_DRAFT = id('event'), K_PLAN = id('plan'), K_DRAFT_PLAN = id('plan')
ids.events.khamisSpring = K_EVENT
ids.events.khamisDraft = K_DRAFT
const kSection = id('section'), kDraftSection = id('section'), kTier = id('tier'), kDraftTier = id('tier')
const kBooths = [], kDraftBooths = []
for (let i = 1; i <= 6; i++) kBooths.push(id('booth'))
for (let i = 1; i <= 4; i++) kDraftBooths.push(id('booth'))
ids.booths.khamisA1 = kBooths[0]
ids.booths.khamisDraftA1 = kDraftBooths[0]

const tail = [] // Khamis rows are inserted after the Lamah tables (same ordering rules).
const tailInsert = (table, rows) => {
  const before = sql.length
  insert(table, rows)
  tail.push(...sql.splice(before))
}
tailInsert('public.venues', [{ id: K_VENUE, organization_id: KHAMIS, name: 'Khamis Courtyard', address: 'Khamis, Bahrain' }])
tailInsert('public.events', [
  {
    id: K_EVENT, organization_id: KHAMIS, venue_id: K_VENUE, name: 'Khamis Spring Souq', slug: 'spring-souq-2027',
    starts_on: '2027-03-11', ends_on: '2027-03-13', status: 'open', booking_mode: 'curated', published_at: '2026-12-05T06:00:00Z',
    deposit_pct: 30, deposit_window_hours: 48, vat_enabled: true, vat_rate_bp: 1000,
  },
  {
    id: K_DRAFT, organization_id: KHAMIS, venue_id: K_VENUE, name: 'Khamis Summer Nights', slug: 'summer-nights-2027',
    starts_on: '2027-06-10', ends_on: '2027-06-12', status: 'draft', booking_mode: 'curated',
  },
])
tailInsert('public.floor_plans', [
  { id: K_PLAN, organization_id: KHAMIS, venue_id: K_VENUE, event_id: K_EVENT, width_m: 24, depth_m: 12 },
  { id: K_DRAFT_PLAN, organization_id: KHAMIS, venue_id: K_VENUE, event_id: K_DRAFT, width_m: 24, depth_m: 12 },
])
tailInsert('public.sections', [
  { id: kSection, organization_id: KHAMIS, floor_plan_id: K_PLAN, letter: 'A', name: 'Courtyard row' },
  { id: kDraftSection, organization_id: KHAMIS, floor_plan_id: K_DRAFT_PLAN, letter: 'A', name: 'Courtyard row' },
])
tailInsert('public.tiers', [
  { id: kTier, organization_id: KHAMIS, event_id: K_EVENT, name: 'Standard', price_fils: 90000 },
  { id: kDraftTier, organization_id: KHAMIS, event_id: K_DRAFT, name: 'Standard', price_fils: 95000 },
])
tailInsert('public.landmarks', [
  { id: id('landmark'), organization_id: KHAMIS, floor_plan_id: K_DRAFT_PLAN, kind: 'entrance', label: 'Gate', x: 10, y: 11, width: 4, depth: 1 },
])
tailInsert('public.zones', [
  { id: id('zone'), organization_id: KHAMIS, floor_plan_id: K_DRAFT_PLAN, name: 'Courtyard', purpose: 'vendors', x: 1, y: 1, width: 18, depth: 8 },
])
tailInsert('public.booth_types', [
  { id: id('type'), organization_id: KHAMIS, event_id: K_DRAFT, name: '3 × 3 m booth', width_m: 3, depth_m: 3 },
])
tailInsert('public.addons', [{ id: id('addon'), organization_id: KHAMIS, event_id: K_DRAFT, name: 'Extra power', price_fils: 12000, stock: 10 }])
tailInsert('public.event_categories', [
  { id: id('cat'), organization_id: KHAMIS, event_id: K_DRAFT, category: 'Food', cap: 2, clash_rule: 'block' },
])
tailInsert('public.booths', [
  ...kBooths.map((bid, n) => ({
    id: bid, organization_id: KHAMIS, floor_plan_id: K_PLAN, event_id: K_EVENT, section_id: kSection, number: n + 1,
    label: `A${n + 1}`, x: 2 + n * 3, y: 4, width: 3, depth: 3, front_side: 's', tier_id: kTier, status: 'open',
  })),
  ...kDraftBooths.map((bid, n) => ({
    id: bid, organization_id: KHAMIS, floor_plan_id: K_DRAFT_PLAN, event_id: K_DRAFT, section_id: kDraftSection, number: n + 1,
    label: `A${n + 1}`, x: 2 + n * 3, y: 4, width: 3, depth: 3, front_side: 's', tier_id: kDraftTier, status: 'open',
  })),
])
// Clay Room trades at both organizers' markets; Karak Corner has applied to Khamis too.
const kApp1 = id('app'), kApp2 = id('app'), kAward = id('award')
ids.khamisApplication = kApp1
apps.push(
  { id: kApp1, organization_id: KHAMIS, event_id: K_EVENT, vendor_id: ids.vendors['clay-room'], status: 'awarded', answers: {}, submitted_at: '2026-12-06T09:00:00Z' },
  { id: kApp2, organization_id: KHAMIS, event_id: K_EVENT, vendor_id: ids.vendors['karak-corner'], status: 'submitted', answers: {}, submitted_at: '2026-12-07T09:00:00Z' },
)
choices.push(
  { id: id('choice'), application_id: kApp1, booth_id: kBooths[0], rank: 1, state: 'awarded' },
  { id: id('choice'), application_id: kApp2, booth_id: kBooths[1], rank: 1, state: 'pending' },
)
awards.push({
  id: kAward, organization_id: KHAMIS, event_id: K_EVENT, booth_id: kBooths[0], application_id: kApp1,
  awarded_by: ids.users.hamad, awarded_at: '2026-12-08T10:00:00Z', deposit_due_at: '2026-12-10T10:00:00Z', status: 'pending_payment',
})
ids.khamisInvoice = issueDeposit({
  org: KHAMIS, event: K_EVENT, vendorId: ids.vendors['clay-room'], appId: kApp1, awardId: kAward, boothLabel: 'A1',
  tier: 'Standard', price: 90000, issuedAt: '2026-12-08T10:00:00Z', dueAt: '2026-12-10T10:00:00Z', paidAt: null,
})
audit.push({ organization_id: KHAMIS, actor_user_id: ids.users.hamad, action: 'award', entity: 'booth', entity_id: kBooths[0], data: { label: 'A1' }, at: '2026-12-08T10:00:00Z' })

// Booth statuses follow the live awards.
const awardedBooths = awards.map((a) => a.booth_id)

sql.push(...tail)
insert('public.applications', apps)
insert('public.application_choices', choices)
insert('public.application_addons', [
  { application_id: ids.demoApplication, addon_id: addonIds.power, quantity: 1 },
  { application_id: ids.demoApplication, addon_id: addonIds.table, quantity: 1 },
])
insert('public.awards', awards)
sql.push(`update public.booths set status = 'awarded' where id in (${awardedBooths.map(q).join(', ')});\n`)
insert('public.invoices', invoices)
insert('public.invoice_lines', lines)
insert('public.payments', payments)
insert('public.audit_log', audit)

// Designs and renders: Brew 973 has started designing D2.
const DESIGN = id('design')
ids.design = DESIGN
insert('public.booth_designs', [
  {
    id: DESIGN, vendor_id: ids.vendors['brew-973'], event_id: EVENT, booth_id: ids.booths.D2, name: 'Brew 973 · D2',
    config: {
      schemaVersion: 1, preset: 'coffee', walls: 'fluted-plaster', floor: 'travertine', accent: 'oak', mood: 'warm-gallery',
      logo: { fascia: true, backWall: true },
      modules: [
        { id: 'coffee-0', kind: 'counter-l', x: 0.25, z: 0.125, rot: 0 },
        { id: 'coffee-1', kind: 'shelving', x: 0, z: -0.8, rot: 0 },
        { id: 'coffee-3', kind: 'plant', x: -1.25, z: -0.75, rot: 0 },
      ],
    },
  },
])
insert('public.booth_renders', [
  {
    id: id('render'), design_id: DESIGN, vendor_id: ids.vendors['brew-973'], event_id: EVENT, user_id: vendorRows.find((v) => v.id === ids.vendors['brew-973']).owner_user_id,
    model: 'gemini-image', resolution: '2K', cost_usd_micros: 50000, status: 'done', image_path: 'renders/brew-973/d2-1.png',
  },
])
insert('public.render_allowances', [{ vendor_id: ids.vendors['brew-973'], event_id: EVENT, free_quota: 3, purchased: 0, used: 1 }])
insert('public.notifications', [
  { id: id('notif'), organization_id: LAMAH, user_id: vendorRows.find((v) => v.id === ids.vendors['qahwa-house']).owner_user_id, vendor_id: ids.vendors['qahwa-house'], channel: 'whatsapp', template: 'request_received', payload: { event: 'Lamah Winter Market' }, status: 'sent', sent_at: '2026-12-01T12:01:00Z' },
  { id: id('notif'), organization_id: KHAMIS, user_id: vendorRows.find((v) => v.id === ids.vendors['clay-room']).owner_user_id, vendor_id: ids.vendors['clay-room'], channel: 'email', template: 'awarded', payload: { event: 'Khamis Spring Souq' }, status: 'sent', sent_at: '2026-12-08T10:01:00Z' },
])

// A draft with a blank floor plan (numbers not locked): where an organizer draws from scratch (M3).
const D_EVENT = id('event'), D_PLAN = id('plan')
ids.events.summerDraft = D_EVENT
ids.floorPlans = { winter: PLAN, spring: S_PLAN, summerDraft: D_PLAN, khamisDraft: K_DRAFT_PLAN }
insert('public.events', [
  {
    id: D_EVENT, organization_id: LAMAH, venue_id: VENUE, name: 'Lamah Summer Nights', slug: 'summer-nights-2027',
    description: 'Evening market in Hall B. Layout not drawn yet.',
    starts_on: '2027-07-01', ends_on: '2027-07-03', daily_hours: { open: '18:00', close: '00:00' },
    expected_visitors_per_day: 3000, status: 'draft', booking_mode: 'curated',
    vat_enabled: true, vat_rate_bp: 1000, max_choices: 3, max_booths_per_vendor: 1, show_vendor_names: true,
  },
])
insert('public.floor_plans', [{ id: D_PLAN, organization_id: LAMAH, venue_id: VENUE, event_id: D_EVENT, width_m: 48, depth_m: 34 }])
insert('public.tiers', [
  { id: id('tier'), organization_id: LAMAH, event_id: D_EVENT, name: 'Prime', price_fils: 220000, sort: 0 },
  { id: id('tier'), organization_id: LAMAH, event_id: D_EVENT, name: 'Standard', price_fils: 160000, sort: 1 },
  { id: id('tier'), organization_id: LAMAH, event_id: D_EVENT, name: 'Best price', price_fils: 120000, sort: 2 },
])
insert('public.booth_types', [
  { id: id('type'), organization_id: LAMAH, event_id: D_EVENT, name: '3 × 3 m booth', width_m: 3, depth_m: 3, inclusions: ['1 power socket', 'Name board'], food_ready: false },
])

// Lock booth numbers on the published plans (sets each section's next free number).
sql.push(`update public.floor_plans set published_at = '2026-12-01T06:00:00Z', numbers_locked = true where id in (${q(PLAN)}, ${q(K_PLAN)}, ${q(S_PLAN)});\n`)
sql.push(
  `insert into private.invoice_sequences (organization_id, next_number) values (${q(LAMAH)}, ${seqs[LAMAH] + 1}), (${q(KHAMIS)}, ${seqs[KHAMIS] + 1});\n`,
)

// ───────── Demo snapshot ─────────
// The preview and a backend-less dev server read the published Lamah events from this
// file (src/features/floor-plan/data/demo.ts), in the same shape the Supabase source returns.
const num = (v) => (v === null || v === undefined ? null : Number(v))
const liveAwards = awards.filter((a) => a.status === 'pending_payment' || a.status === 'confirmed')
function snapshot(eventId) {
  const ev = rowsOf['public.events'].find((e) => e.id === eventId)
  const venue = rowsOf['public.venues'].find((v) => v.id === ev.venue_id)
  const org = rowsOf['public.organizations'].find((o) => o.id === ev.organization_id)
  const fp = rowsOf['public.floor_plans'].find((p) => p.event_id === eventId)
  const tiers = rowsOf['public.tiers'].filter((t) => t.event_id === eventId)
  const booths = rowsOf['public.booths'].filter((b) => b.event_id === eventId)
  const awarded = new Set(liveAwards.map((a) => a.booth_id))
  const submitted = new Set(apps.filter((a) => a.event_id === eventId && a.status === 'submitted').map((a) => a.id))
  const demand = {}
  for (const c of choices) if (submitted.has(c.application_id) && c.state === 'pending') demand[c.booth_id] = (demand[c.booth_id] ?? 0) + 1
  const plan = {
    event: {
      id: ev.id, slug: ev.slug, orgSlug: org.slug, name: ev.name, organizationName: org.name, venueName: venue.name, startsOn: ev.starts_on, endsOn: ev.ends_on,
      expectedVisitorsPerDay: num(ev.expected_visitors_per_day), showVendorNames: !!ev.show_vendor_names, vatEnabled: !!ev.vat_enabled,
      vatRateBp: ev.vat_rate_bp ?? 0, applicationDeadline: ev.application_deadline ?? null,
    },
    floor: {
      id: fp.id, organizationId: ev.organization_id, width: fp.width_m, depth: fp.depth_m, areaSqm: num(fp.area_sqm),
      approximate: !!fp.is_approximate, numbersLocked: fp.id !== D_PLAN, version: null, background: null, brief: fp.brief ?? null,
    },
    zones: (rowsOf['public.zones'] ?? []).filter((z) => z.floor_plan_id === fp.id).map((z) => ({
      id: z.id, name: z.name, purpose: z.purpose, categories: z.categories ?? [], x: z.x, y: z.y, width: z.width, depth: z.depth,
    })),
    sections: rowsOf['public.sections'].filter((x) => x.floor_plan_id === fp.id).map((x) => ({
      id: x.id, letter: x.letter, name: x.name ?? null, direction: x.numbering_direction ?? 'ltr', startNumber: x.start_number ?? 1,
      prefixStyle: x.prefix_style ?? 'letter_number',
    })),
    landmarks: rowsOf['public.landmarks'].filter((l) => l.floor_plan_id === fp.id).map((l) => ({
      id: l.id, kind: l.kind, label: l.label ?? null, x: l.x, y: l.y, width: l.width ?? 0, depth: l.depth ?? 0,
    })),
    tiers: tiers.map((t) => ({ id: t.id, name: t.name, priceFils: t.price_fils, sort: t.sort ?? 0 })),
    boothTypes: rowsOf['public.booth_types'].filter((t) => t.event_id === eventId).map((t) => ({
      id: t.id, name: t.name, inclusions: t.inclusions ?? [], foodReady: !!t.food_ready,
    })),
    categories: rowsOf['public.event_categories'].filter((c) => c.event_id === eventId).map((c) => ({
      category: c.category, cap: c.cap ?? null, clashRule: c.clash_rule ?? 'warn',
    })),
    booths: booths.map((b) => ({
      id: b.id, label: b.label, number: b.number ?? null, x: b.x, y: b.y, width: b.width, depth: b.depth, front: b.front_side,
      status: awarded.has(b.id) ? 'awarded' : b.status, sectionId: b.section_id ?? null, zoneId: b.zone_id ?? null,
      tierId: b.tier_id ?? null, boothTypeId: b.booth_type_id ?? null,
      priceFils: b.price_override_fils ?? tiers.find((t) => t.id === b.tier_id)?.price_fils ?? null,
      isCorner: !!b.is_corner, openSides: b.open_sides ?? 1, neighbourIds: b.neighbour_ids ?? [], distances: b.distances_m ?? {},
      footfall: b.footfall ?? null, footfallScore: b.footfall_score ?? null, labelManual: false,
    })),
    demand,
    occupants: liveAwards.filter((a) => a.event_id === eventId).map((a) => {
      const app = apps.find((x) => x.id === a.application_id)
      const v = vendorRows.find((x) => x.id === app.vendor_id)
      return { boothId: a.booth_id, category: v.category, businessName: v.business_name }
    }),
  }
  const summary = {
    id: ev.id, slug: ev.slug, orgSlug: org.slug, name: ev.name, venueName: venue.name, startsOn: ev.starts_on, endsOn: ev.ends_on,
    boothCount: booths.length, openCount: plan.booths.filter((b) => b.status === 'open').length,
    approximate: plan.floor.approximate, areaSqm: plan.floor.areaSqm, status: ev.status,
  }
  const iso = (v) => (v ? new Date(v).toISOString() : null)
  const setup = {
    id: ev.id, organizationId: ev.organization_id, orgSlug: org.slug, status: ev.status, publishedAt: iso(ev.published_at), version: null,
    inviteToken: null,
    basics: {
      name: ev.name, slug: ev.slug, description: ev.description ?? '', venueName: venue.name, startsOn: ev.starts_on, endsOn: ev.ends_on,
      dailyHours: ev.daily_hours ?? null, expectedVisitorsPerDay: num(ev.expected_visitors_per_day), bookingMode: ev.booking_mode ?? 'curated',
    },
    rules: { maxChoices: ev.max_choices ?? 3, maxBoothsPerVendor: ev.max_booths_per_vendor ?? 1, showVendorNames: !!ev.show_vendor_names },
    payments: {
      depositPct: ev.deposit_pct ?? 30, depositWindowHours: ev.deposit_window_hours ?? 48, vatEnabled: ev.vat_enabled ?? true,
      vatRateBp: ev.vat_rate_bp ?? 1000, refundPolicy: ev.refund_policy ?? '', applicationDeadline: iso(ev.application_deadline),
      awardDate: iso(ev.award_date), balanceDueAt: iso(ev.balance_due_at),
    },
    form: { questions: ev.form?.__json ?? ev.form ?? [], requiredDocuments: ev.required_documents ?? [] },
    tiers: tiers.map((t) => ({ id: t.id, name: t.name, priceFils: t.price_fils, earlyBirdPriceFils: t.early_bird_price_fils ?? null, earlyBirdEndsAt: null, sort: t.sort ?? 0 })),
    boothTypes: rowsOf['public.booth_types'].filter((t) => t.event_id === eventId).map((t) => ({
      id: t.id, name: t.name, width: t.width_m, depth: t.depth_m, inclusions: t.inclusions ?? [], foodReady: !!t.food_ready,
    })),
    addons: (rowsOf['public.addons'] ?? []).filter((a) => a.event_id === eventId).map((a) => ({ id: a.id, name: a.name, priceFils: a.price_fils, stock: a.stock ?? null })),
    categories: rowsOf['public.event_categories'].filter((c) => c.event_id === eventId).map((c) => ({
      id: c.id, category: c.category, cap: c.cap ?? null, clashRule: c.clash_rule ?? 'warn',
    })),
  }
  // The award desk's requests, vendors and awards (src/features/award-desk/demo-source.ts).
  const evApps = apps.filter((a) => a.event_id === eventId && a.status !== 'draft')
  const evVendorIds = [...new Set(evApps.map((a) => a.vendor_id))]
  const docs = rowsOf['public.vendor_documents'] ?? []
  const desk = {
    requests: evApps.map((a) => ({
      id: a.id, vendorId: a.vendor_id, status: a.status, submittedAt: a.submitted_at ?? null, declineReason: a.decline_reason ?? null,
      answers: a.answers ?? {},
      choices: choices.filter((c) => c.application_id === a.id).map((c) => ({ boothId: c.booth_id, rank: c.rank, state: c.state })),
    })),
    vendors: evVendorIds.map((vid) => {
      const v = vendorRows.find((x) => x.id === vid)
      const past = apps.filter((a) => a.vendor_id === vid && a.organization_id === ev.organization_id && a.event_id !== eventId && a.status !== 'draft')
      const due = invoices.filter((i) => i.vendor_id === vid && i.organization_id === ev.organization_id && i.kind === 'deposit' && (i.paid_at || i.due_at < '2026-12-13'))
      return {
        id: vid, name: v.business_name, category: v.category, description: v.description ?? null, instagram: v.instagram ?? null, rating: v.rating ?? null,
        documents: docs.filter((d) => d.vendor_id === vid).map((d) => ({ type: d.doc_type, expiresOn: d.expires_on ?? null, verified: !!d.verified_at })),
        history: {
          events: past.length,
          booths: awards.filter((w) => past.some((a) => a.id === w.application_id)).length,
          declined: past.filter((a) => a.status === 'declined').length,
          depositsDue: due.length,
          depositsOnTime: due.filter((i) => i.paid_at && i.paid_at <= i.due_at).length,
        },
      }
    }),
    awards: awards.filter((w) => w.event_id === eventId).map((w) => {
      const inv = invoices.find((i) => i.award_id === w.id)
      return {
        id: w.id, boothId: w.booth_id, applicationId: w.application_id, status: w.status, awardedAt: w.awarded_at, depositDueAt: w.deposit_due_at ?? null,
        invoiceNumber: inv?.number ?? null, invoiceTotalFils: inv?.total_fils ?? null,
      }
    }),
    nextInvoiceNumber: seqs[ev.organization_id] + 1,
  }
  // Invoices and payments (src/features/invoices/demo-source.ts). Parties mirror private.invoice_parties().
  const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''))
  const seller = strip({
    name: org.name, crNumber: org.cr_number, vatTrn: org.vat_trn, address: org.address, email: org.email, phone: org.phone,
    bankDetails: org.bank_details, footer: org.invoice_footer,
  })
  const evInvoices = invoices.filter((i) => i.event_id === eventId)
  const billing = {
    org: {
      id: org.id, name: org.name, crNumber: org.cr_number ?? null, vatTrn: org.vat_trn ?? null, address: org.address ?? null,
      email: org.email ?? null, phone: org.phone ?? null, bankDetails: org.bank_details ?? null, footer: org.invoice_footer ?? null,
      invoicePrefix: org.invoice_prefix, paymentsMode: org.payments_mode ?? 'off',
    },
    invoices: evInvoices.map((i) => {
      const v = vendorRows.find((x) => x.id === i.vendor_id)
      const u = users.find((x) => x.id === v.owner_user_id)
      const w = awards.find((x) => x.id === i.award_id)
      return {
        id: i.id, number: i.number, kind: i.kind, status: i.status, issuedAt: iso(i.issued_at), dueAt: iso(i.due_at),
        subtotalFils: i.subtotal_fils, vatFils: i.vat_fils, totalFils: i.total_fils, paidAt: iso(i.paid_at), note: i.note ?? null,
        vendorId: i.vendor_id, awardId: i.award_id ?? null, boothId: w?.booth_id ?? null, creditsInvoiceId: i.credits_invoice_id ?? null,
        lines: lines.filter((l) => l.invoice_id === i.id).map((l) => ({
          description: l.description, quantity: l.quantity, unitPriceFils: l.unit_price_fils, vatRateBp: l.vat_rate_bp,
          subtotalFils: l.subtotal_fils, vatFils: l.vat_fils, totalFils: l.total_fils,
        })),
        payments: payments.filter((x) => x.invoice_id === i.id).map((x) => ({
          id: x.id, method: x.method, gateway: x.gateway ?? null, reference: x.gateway_ref ?? null, amountFils: x.amount_fils, paidAt: iso(x.paid_at),
        })),
        parties: {
          seller,
          buyer: strip({ name: v.business_name, crNumber: v.cr_number, contact: v.contact_name, email: u?.email, phone: u?.phone }),
          event: strip({ name: ev.name, venue: venue.name, startsOn: ev.starts_on, endsOn: ev.ends_on }),
        },
      }
    }),
  }
  return { organizationId: ev.organization_id, summary, plan, setup, desk, billing }
}
writeFileSync(
  path.join(ROOT, 'src/features/floor-plan/data/demo-plans.json'),
  JSON.stringify({ generatedBy: 'scripts/gen-seed.mjs', events: [snapshot(EVENT), snapshot(S_EVENT), snapshot(D_EVENT)] }) + '\n',
)

const header = `-- GENERATED by scripts/gen-seed.mjs — do not edit by hand.
-- "Lamah Winter Market" sample from the prototype: 48 booths, 22 taken, open requests,
-- deposit invoices. "Lamah Spring Bazaar", generated from a rough 1000 sqm brief.
-- Plus "Souq Al Khamis", a second organizer for cross-org RLS tests.
-- Local demo sign-in: vendor +973 3612 3456 (Qahwa House), code 123456.

begin;
`
const usersSql = (() => {
  const before = sql.length
  insert('auth.users', users)
  return sql.splice(before)
})()
writeFileSync(path.join(ROOT, 'supabase/seed.sql'), header + [...usersSql, ...sql].join('\n') + '\ncommit;\n')
writeFileSync(path.join(ROOT, 'supabase/tests/seed-ids.json'), JSON.stringify(ids, null, 2) + '\n')
console.log(
  `seed.sql: ${users.length} users, ${vendorRows.length} vendors, ${boothRows.length + springRows.length + kBooths.length + kDraftBooths.length} booths, ` +
    `${apps.length} applications, ${awards.length} awards, ${invoices.length} invoices`,
)
