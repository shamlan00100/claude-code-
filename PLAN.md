# SOUQOS — Build Plan

Booking software for mall pop-up and bazaar organizers. Organizers draw their space once; vendors pick, pay for and design their booth from a link.

Reference material (read before starting):
- Prototype (organizer award desk + vendor floor plan, requests, invoices): https://claude.ai/artifact/VaxCCVGBPECz3xxeRcBG3J
- Build spec (event setup, floor plan, numbering, data model): https://claude.ai/artifact/XRP3h6schQBPE9ii7CdeWr
- SaaS plan (customers, pricing, roadmap): https://claude.ai/artifact/NdQtsyaW5JzJpFFmcspRty

---

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| App | Vite + React + TypeScript + Tailwind + shadcn/ui | Same stack Lovable generates, so the repo stays editable in both tools |
| Backend | Supabase (Postgres, Auth, Storage, Edge Functions), standalone | RLS for multi-tenant data; migrations live in `supabase/migrations` |
| 3D | three.js via @react-three/fiber + @react-three/drei | Booth designer |
| Floor plan | SVG rendered from the `booths` table (metres → px) | Crisp, clickable, cheap; same as the prototype |
| Payments | Payment-link gateway that supports BenefitPay + cards (decision open) | Behind a `payments` adapter so the provider can change |
| AI renders | Server-side image API call from an Edge Function (Gemini image model) | Keys stay server-side; cost metered per vendor |
| Messages | Email (Resend) first, WhatsApp templates later | |

**Repo setup (decision):**
- **Option A (recommended):** create the project in Lovable on Lovable Cloud, connect GitHub, clone that repo and build with Claude Code. Lovable and Claude Code both work on the same repo.
- **Option B:** a standalone Vite + Supabase repo, with no Lovable.

**Decided 2026-12-13: Option B.** Standalone Vite + Supabase repo. Schema changes are migration files in `supabase/migrations`, applied with the Supabase CLI.

---

## 2. Design system: SOUQOS

**The brand is SOUQOS**, the operating system for markets and pop-ups. The full guide is [`docs/SOUQOS-DESIGN.md`](docs/SOUQOS-DESIGN.md) and the code side is [`docs/design-system.md`](docs/design-system.md). It replaced the earlier "warm" placeholder (ivory, Cormorant, champagne) in December 2026.

- **Colour:**
  - Ink navy `#0B1220`, mist greys and white.
  - Signal green is kept for the primary action in dark mode, success, selection and focus, and the lit booth (the logo's, and the vendor's selected booth on the floor plan).
  - Amber is for warnings, red for errors.
  - Light and dark themes, plus a System option.
- **Type:** Plus Jakarta Sans 700 for headings (−0.02em) and 800 for the logo; Inter for the UI; numbers `tabular-nums`.
- **Shape:** radius 12 for cards, 10 for controls, 999 for chips, 6 for booths. 1px borders, and shadows only on raised panels. Motion 180ms ease-out; honour `prefers-reduced-motion`.
- **Logo:** the U drawn as a small floor plan with one booth lit green (`src/components/brand/Logo.tsx`). The app header is an ink brand bar in both themes.
- Arabic-ready from day one: CSS logical properties (`ms-*`, `pe-*`), no left/right hardcoding, all strings through i18n.
- **Booth materials rule:** the booth's materials stay muted (oak, walnut, travertine, fluted plaster, linen, brass, matte black). **The vendor's logo and brand colours are exempt**: a bright red logo appears exactly as uploaded.

---

## 3. Build order

Each milestone ends with a working, demoable app. Don't start the next until the acceptance checks pass.

### M0 — Foundations ✅
- Repo, Tailwind theme from the tokens above, fonts, shadcn components restyled.
- Auth: phone number + OTP for vendors; email or phone for organizers.
- App shell with two areas: `/org/*` (organizer) and `/v/*` (vendor). Role switch if a user is both.
- **Done when:** both shells render in the new design and sign-in works.
- **Status (2026-12-13):** done. Both shells render at 390px and 1440px. The sign-in flows pass tests against a stand-in auth adapter, and `npm run dev` without a backend uses a dev stand-in (code 123456). Still open: a real sign-in against a Supabase project, which needs a project and an SMS provider.
- **Decisions:** Tailwind v4 with the tokens in `@theme` (the only place hex values live). shadcn components written by hand and restyled. Fonts self-hosted via Fontsource. Organizers sign in with an email code by default (no passwords). Roles come from `org_members` / `vendors` rows (M1); the area switch shows only to users with both. ESLint blocks physical left/right utilities and raw hex in components. Bare 8-digit phone numbers are treated as Bahrain (+973).

### M1 — Data model, RLS, seed data ✅
- Tables from the build spec: organizations, org_members, venues, landmarks, events, event_floor_plans, sections, booth_types, tiers, booths, addons, event_categories, vendors, vendor_documents, applications, application_choices, awards, invoices, invoice_lines, payments, notifications, audit_log, booth_designs, booth_renders.
- Money stored as **integer fils** (1 BHD = 1000 fils). Timestamps in UTC, displayed in Asia/Bahrain.
- RLS on every table (vendors see only their own rows; org members only their org).
- Seed: the "Lamah Winter Market" sample (48 booths, 22 taken, vendors, invoices) from the prototype.
- **Done when:** RLS tests pass for organizer A, organizer B and vendor; seed loads.
- **Status (2026-12-13):** done. 3 migrations, seed of the prototype's Lamah Winter Market, 325 database tests passing on local Postgres 16 (`npm run test:db`). Not yet run against a hosted Supabase project.
- **Decisions:**
  - One `floor_plans` table replaces `event_floor_plans`: `event_id` null = the venue's saved layout, set = the event's own copy.
  - Added tables: `application_addons`, `render_allowances`, `private.invoice_sequences` (gapless numbers, row-locked). Check-ins wait for M11.
  - Org-scoped tables carry `organization_id`; a trigger checks it matches the parent row.
  - Vendor profiles belong to the vendor; organizers read a profile only after that vendor applies to one of their events. This works whichever way the vendor-pool decision goes.
  - Published events (not invite-only) and their floor plans are readable by anyone, signed in or not. Invite-only events are readable by vendors who applied.
  - Roles: owner, manager (setup, awards), finance (applications, invoices), door staff (layout and awards, no money).
  - Awards, invoices, payments, renders, notifications and the audit log have no client write policies; they are written by security-definer functions from M7 on. One live award per booth is a unique index.
  - Invoices: only status/paid_at may change (forward only); never deleted; totals must equal their lines at commit; credit notes carry negative totals and point at the invoice they correct. Numbers look like `LAM-00001`, per organization, no yearly reset.
  - VAT is per line, in basis points, rounded half away from zero to the fils.
  - Booth numbers: after `numbers_locked`, a booth keeps its number and label; new booths take the section's next free number; a booth with requests or an award can't be deleted; plans can't be unlocked.
  - Render cost is stored in USD micros (integer).
  - RLS tests run against a local Postgres with a small stand-in for Supabase's `auth` schema (`supabase/tests/auth-shim.sql`), because Supabase's Docker images can't be pulled here.
  - Design tokens are semantic roles with swappable theme files (`docs/design-system.md`); `/design` is a living style guide with a theme switcher.
  - A static preview (`npm run build:preview`) is published as a private Claude artifact; it uses the in-memory sign-in (code 123456).
- **Carried into M2:** generate Supabase TypeScript types from the schema (the Supabase CLI generator needs Docker images that are blocked here; write a small generator from the Postgres catalog, or run it once a hosted project exists).

### M2 — Floor plan viewer (read-only) ✅
- SVG plan from `booths` + `landmarks`: walls, entrance, stage, food court; booth front edge; status colours; filters; zoom; flow and footfall layers.
- Booth detail panel: tier, price, facing, footfall, distances, neighbours, clash warning.
- **Added (2026-12-13):** plans from a rough brief. Organizers often know only "about 1000 sqm, food at the back, fashion on one side, accessories on the other, info desk front and centre". A plan can now start from that and be refined later.
- **Done when:** the seeded event looks and behaves like the prototype, in the new design.
- **Status (2026-12-13):** done. Vendors open `/v/events/<org>/<event>`, organizers `/org/events/<id>/plan`. Both seeded events render at 390px and 1440px with no page overflow and no console errors; booths are 44px tap targets on phones (the plan starts zoomed in and scrolls inside its card). 38 unit tests, 345 database tests. Screenshots in `docs/screens/m2/`.
- **Decisions:**
  - **Zones** (`zones` table): named areas of a plan (Food, Fashion …) with a purpose (vendors, food, reserved), the vendor categories they are meant for, and the placement hint they came from. Booths have a `zone_id`. Floor plans gained `area_sqm`, `is_approximate` and `brief` (the inputs the layout was generated from).
  - **Layout generator** (`src/features/floor-plan/layout/engine.ts`): room size from area (1000 sqm square → 31.5 × 31.5 m), a 3 × 3 placement grid (back/middle/front × left/centre/right), an entrance plaza at the front, 3 m aisles and a perimeter walkway. Zones fill with rows or back-to-back islands, turned to columns when that fits more; food zones get a kitchen row against the wall and seating in front; space nobody asked for becomes "General". Sections are lettered back to front, left to right. Booths on landmarks are dropped. The same file derives corner, neighbours, distances, footfall and a suggested tier; M3's `derive_booth_attributes` should reuse these rules.
  - The generator is pure, dependency-free TypeScript that the seed script imports directly (Node type stripping), so the demo data and the app use one implementation.
  - Seed adds **Lamah Spring Bazaar**, generated from the 1000 sqm brief (32 booths, 4 awarded), with vendor names hidden on the public map.
  - **Map read model:** vendors can't read other vendors' applications or awards, so two functions expose only aggregates: `booth_demand(event)` (open request count per booth) and `booth_occupants(event)` (category always, business name only when the organizer shows names, or to members).
  - Prime = the most expensive tier, best price = the cheapest. Clash warning = a neighbour already awarded to a vendor in the viewer's category. Passers-by is an estimate from expected visitors × footfall band, labelled as such.
  - Visitor flow is a route search on a 0.5 m grid from the entrance to the stage, food court, info desk and lounge, preferring long straight runs.
  - Data access goes through a `PlanSource` with two implementations: Supabase (RLS + the two functions) and a demo snapshot written by `scripts/gen-seed.mjs` (`src/features/floor-plan/data/demo-plans.json`), used by the preview and by dev without a backend.
  - Supabase TypeScript types are generated from the local database by `scripts/gen-types.mjs` (`npm run db:types`).
  - The product is not called "Lamah". Working name "Booths" (renamed **SOUQOS** in December 2026), one string in `en.json`; "Lamah Events" is only a sample organizer.

### M3 — Floor plan editor (organizer) ✅ (acceptance timing pending)
- Upload venue plan (image/PDF), set scale by two points + real distance.
- Tools: Row, Island (back-to-back), Single; snap to 0.5 m; landmarks drag-and-drop.
- Sections lettered automatically; numbering settings (start, direction, prefix); renumber until publish, then lock.
- `derive_booth_attributes(floor_plan_id)` computes corner, neighbours, facing, distances, footfall score and suggested tier, re-run on every layout change.
- **Done when:** an organizer can draw the sample hall from a blank canvas in under 15 minutes.
- **Status (2026-12-13):** built. 55 app tests and 357 database tests pass; screenshots in `docs/screens/m3/`. The sample hall is 1 row + 2 islands + 1 row + ~12 landmarks, i.e. a handful of drags, but the 15-minute check has not been timed with a real person yet: that is the one open acceptance item.
- **Decisions:**
  - The editor saves the whole layout in one call, `save_floor_plan(plan, layout, expected_version)` (security invoker, so RLS still applies). It is all-or-nothing, uses `floor_plans.updated_at` as an optimistic version (a stale save is refused, never merged), and refuses to remove a booth with requests or an award.
  - Numbering (`renumber_booths`) and attributes (`derive_booth_attributes`) run in SQL on every save and mirror the TypeScript rules exactly (tests compare them). Before publish, booths renumber freely; `lock_booth_numbers` locks them for good and new booths then take the next free number in their section.
  - The footfall score is computed in the browser from the heat field and sent with the layout; the database ranks it into thirds. The viewer's footfall layer is a heat map over aisles and walkways, and plans open fitted to the screen.
  - Venue drawings (image or PDF via pdf.js, first page) go to a private `venue-plans` storage bucket, one folder per organization; scale is set by marking a known distance.
  - Seed adds an unpublished draft, "Lamah Summer Nights", with no layout, so the blank-canvas flow is demoable.
  - **Hosted Supabase:** project `booths` (ref `sviwugqjxdontbjkqzfo`, ap-south-1). All 5 migrations applied; sample data loaded through the Supabase connector (this container cannot reach supabase.co directly) and checked against the local database (same counts and invoice totals). Security advisor: the only warnings are `booth_demand` / `booth_occupants` being callable by anon, which is intended (counts and categories only, guarded by event visibility) and an info note that `private.invoice_sequences` has no policies (intended: no direct access). The app reads the URL and publishable key from `.env` (not committed; see `.env.example`). Unit tests and the static preview ignore it and use the demo data.
  - Still to do in the Supabase dashboard (owner): email OTP template using `{{ .Token }}`, and an SMS provider for phone codes.

### M4 — Event setup wizard ✅
- 7 steps: basics, floor plan, booth types + tiers + add-ons, categories + caps + clash rule, application form + documents, payments (deposit %, windows, VAT, refund policy), review + publish.
- Booking mode: curated / instant / invite-only. Copy from a past event.
- **Done when:** a published event has a public link and locked booth numbers.
- **Status (2026-12-13):** done. 64 app tests and 384 database tests pass; screenshots in `docs/screens/m4/`. A copied or new event publishes to `/e/<org>/<event>` with its booth numbers locked (tested in the database and through the UI).
- **Decisions:**
  - `create_event(org, basics, copy_from)` makes the draft and its own floor plan in one transaction. Copying brings the layout, tiers, booth types, add-ons, categories, rules, form and refund terms; dates and deadlines are blank and every booth starts open. The venue is found by name (case-insensitive) or created. A taken link gets `-2`, `-3`…
  - `save_event_setup(event, setup, expected_version)` saves all steps at once with an optimistic version (`events.updated_at`), like the floor plan. It refuses to remove a tier or booth type that booths use, or an add-on a vendor asked for, and to change the link after publishing.
  - Booths without a tier can take their suggested tier in one click (`apply_suggested_tiers`): busy corners get the dearest tier, other corners the middle, the rest the cheapest (same rule as M3's `derive_booth_attributes`).
  - `event_publish_problems` is the single list of what blocks publishing (no booths, no tiers, unpriced booths, past start, no deadline unless instant, deadline after start, award before deadline, balance after start, no refund terms). The wizard mirrors it in `src/features/event-setup/logic.ts` to mark steps that need work.
  - `publish_event` sets the event to `open`, locks booth numbers and, for invite-only events, creates an invite token. Invite-only events stay hidden from the public; the token link opens them (M6).
  - The application form is a JSON list of questions (short text, paragraph, yes/no, pick one) on `events.form`; required documents are `events.required_documents` (CR, food licence, municipality permit, insurance or custom).
  - Deadlines are entered in Bahrain time (UTC+3, no daylight saving) and stored in UTC.
  - The public event page (`/e/:org/:event`) shows the event and its floor plan without signing in; "Apply" leads to vendor sign-in and back.

### M5 — Vendor onboarding ✅ (timing with a real person pending)
- Profile: business name, category, description, Instagram, photos, CR.
- **Logo upload:** PNG/SVG with transparent background preferred. A JPG gets automatic background removal, with the note: *"Auto-cut may not be perfect. Upload a transparent PNG for best results."* Store the original and the cut-out.
- Brand colours (optional, up to 3).
- Documents with expiry dates.
- **Done when:** a vendor can sign up from a WhatsApp link on a phone in under 3 minutes.
- **Status (2026-12-13):** done. 79 app tests and 404 database tests pass; screenshots in `docs/screens/m5/`. The whole path (event link → Apply → phone code → 3 steps → back on the event) runs at 390px with no overflow, no console errors and no tap target under 44px. Only two fields are required, so it should fit well inside 3 minutes; a timed run by a real person on a phone is still to do.
- **Decisions:**
  - Sign-up lives at `/v/welcome?next=…`: 1. business (name and category required; contact name, Instagram, description optional), 2. logo and colours (skippable), 3. documents (skippable). Every vendor screen sends a vendor without a finished profile there and brings them back to the page they came from (same-site paths only).
  - One vendor profile per user (`vendors_one_per_user`). Instagram is stored as a bare lowercase handle (links and @ are stripped); colours as lowercase `#rrggbb`, up to 3.
  - Logo: the original file is always kept. SVGs and PNGs that already have transparency are used as they are; anything else gets its background removed in the browser (flood fill from the edges using the border colour, soft edge, trimmed), marked `logo_cutout_auto` so the app shows the auto-cut note. Shapes enclosed by the mark keep their colour. Suggested brand colours come from the logo. No AI and no outside service is involved.
  - Photos (up to 6) are shrunk to 1600 px JPEGs on the phone before upload.
  - Files live in the private `vendor-files` bucket under `<vendor_id>/logo|photos|docs/…`, shown through short-lived signed links. The vendor manages them; owners and managers of organizations the vendor applied to can read them.
  - Vendors cannot set their own rating or mark their own documents verified (triggers). `verify_vendor_document` is for owners and managers of an organization the vendor applied to; a new file, type or expiry date clears the check.
  - Document status: valid, expires within 30 days, expired, or no expiry (Bahrain dates).
  - Link previews in WhatsApp still show the generic app title; per-event previews need server-rendered meta tags (later, with hosting).

### M6 — Vendor booking ✅
- Event page → floor plan → booth panel → rank up to 3 → add-ons → form questions → submit.
- My requests: status tracker, edit until the deadline.
- Instant mode: hold booth 10 min during checkout.
- **Done when:** the full request flow works on a 390px-wide phone.
- **Status (2026-12-13):** done. 93 app tests and 415 database tests pass; screenshots in `docs/screens/m6/`. The full path (event link → sign-up → tap booth → add two booths → rank → add-on → questions → documents → send → My requests → withdraw prompt) runs at 390px with no overflow, no console errors and no tap target under 44px. An event created and published in the preview can be requested (unit-tested).
- **Decisions:**
  - Vendors no longer write requests, choices or add-ons directly. Every change goes through `submit_application` / `withdraw_application`, which check deadline, max choices, booth state and holds, `block` clash rules, add-on stock, required answers and required documents (valid on the first day of the event). Refusals carry a code (`detail`) the app translates.
  - A request is sent whole (choices replaced, ranked). The app sends the version it last saw; a change made on another device in the meantime is refused, not overwritten.
  - A withdrawn request can be sent again before the deadline.
  - Instant events: `hold_booth` holds one booth per vendor for 10 minutes (holding another releases the first); an expired hold reads as open everywhere. In M6 an instant request is sent with the booth held; checkout and payment come with M8.
  - Invite-only events: the link carries a token; `accept_invite` creates a draft request, which makes the event visible to that vendor only.
  - The request being put together is kept in the browser until sent, so a vendor can leave and come back.
  - The estimate shows the first choice plus add-ons, VAT per line, and the deposit. Nothing is charged at request time.
  - Sample data: the Winter Market deadline moved to 4 Jan 2027 so the demo stays bookable for a while.

### M7 — Award desk (organizer) ✅
- Contested booths first; vendor cards with history, on-time rate, rating, flags.
- `award_booth(application_id, booth_id)` as ONE database function: checks caps, writes award, cascades others to their next choice, creates the deposit invoice. All in one transaction.
- Waitlist, decline with reason, bulk-award uncontested first choices.
- **Done when:** two organizers awarding the same booth at once can't both succeed.
- **Status (2026-12-13):** done. 103 app tests and 426 database tests pass; screenshots in `docs/screens/m7/` (organizer at 1440px, plus the desk at 390px with no overflow). The "done when" check is a database test: two real connections award C1 at the same moment (owner and manager); the second waits on the first, then is refused with `booth_taken`, and only one live award exists.
- **Decisions:**
  - **One function, one lock.** `award_booth` locks the event row first, so awards within an event run one after another. That makes the booth check, the vendor's booth limit and the category cap safe together (two awards in the same category can't both take the last place). Awards are rare, so the queueing costs nothing noticeable. The unique index on live awards stays as a second guard.
  - **What it checks, in order:** event published; request sent, waitlisted or already awarded (multi-booth); booth in the event, not awarded, not blocked, not held by another vendor, priced; vendor below `max_booths_per_vendor`; category cap; blocking clash with a same-category neighbour. A warning clash is shown on the card, not refused.
  - **What it writes:** the award (`pending_payment`, deposit due after `deposit_window_hours`; `confirmed` with no invoice when the deposit is 0%), booth `awarded` and its hold cleared, the choice `awarded` (added as a choice when the organizer offers a booth the vendor didn't pick), the vendor's other choices `passed` once they reach their booth limit, everyone else's pending choice on that booth `passed` (they move on to their next choice; their request stays waiting), the deposit invoice (deposit % of the booth price, VAT per line, next gapless number) with one line, an audit row and a queued `awarded` notification.
  - **A request with no choices left stays waiting** and shows under "No booth left", so the organizer can offer another booth, waitlist or decline. It is not waitlisted automatically.
  - **Decisions are functions too.** `decide_application(request, 'waitlist' | 'decline' | 'reopen', reason)`. Decline needs a reason (shown to the vendor on My requests), passes their choices and frees their holds. Reopen brings a declined request's choices back where the booth is still free. The M1 policy that let managers update requests directly is gone: it also allowed moving an awarded request back.
  - **Bulk award** (`award_uncontested`) takes waiting requests in the order they were sent and awards each one's top free choice that no other active request asks for at all. One that fails a check (a full cap, a blocking clash) is skipped and reported; the rest go ahead.
  - **Vendor cards:** rating, Instagram, history with this organizer only (earlier events, booths, deposits paid on time), and flags: missing or expiring documents, documents not checked, category full, late payer (under 80% on time, at least 2 deposits), declined before, no booth left. Finance can read the desk (RLS) but only owners and managers can decide.
  - **Preview:** decisions are kept in the browser with the demo event, so the floor plan and the vendor's own "My requests" follow them. A request sent from the preview's vendor side appears on the desk.
  - The seed gives the Winter applicants documents and ratings: Seef Florals has no food licence and Mint Tea Cart's runs out before the market, to show the flags.

### M8 — Invoices and payments ✅
- Sequential VAT-compliant invoice numbers per organization; invoices are never edited (credit notes instead).
- Deposit on award, balance on the balance date, add-on invoices.
- Payment links through the gateway adapter; webhook marks paid; manual "mark paid" for bank transfer.
- Scheduled job: reminder at half the deposit window, auto-expire unpaid awards, offer to waitlist.
- PDF invoice with organizer branding.
- **Done when:** a test payment flips status, sends a receipt and appears in the organizer's report.
- **Status (2026-12-14):** done. 113 app tests and 445 database tests pass; screenshots in `docs/screens/m8/` (organizer at 1440px and vendor at 390px, light and dark, plus the printed credit note). The "done when" check runs twice: a database test (`pay_invoice_test` marks the deposit paid, confirms the booth, issues the balance, and queues a `receipt` notification) and an app test (the vendor pays in test mode and sees the receipt; the organizer's report counts it).
- **Decisions:**
  - **The invoice keeps who and what it was for.** `invoices.parties` freezes the seller (organization name, CR, VAT TRN, address, contact, bank details, footer), the buyer (business, CR, contact) and the event at issue. Changing settings later never changes an issued invoice.
  - **One gapless sequence per organization, prefix fixed once used** (`LAM-00049`). The prefix is set in Settings and locks with the first invoice; the database refuses a change (`prefix_locked`).
  - **VAT per line, half away from zero.** Titled "Tax invoice" when the organization has a VAT number, else "Invoice". Credit notes mirror the lines with negative quantities.
  - **Paying a deposit confirms the booth** and issues the balance (booth price less the deposit subtotal) due on the balance date, or the event start, and an add-on invoice for what the vendor picked. Part payments are allowed; overpaying is refused.
  - **A credit note on a booth's deposit or balance cancels the booth:** every open or paid invoice of it is credited, the award ends, the booth opens again and the request goes back to waiting. The refund due (what was paid) is reported, not paid out: refunds happen outside the app.
  - **Who can do what.** Owners and finance record payments and issue credit notes; managers see invoices; door staff see none. Only owners change Settings. Vendors see their own invoices and pay them.
  - **Payments mode per organization: off or test.** Off: vendors pay by transfer or in person and the organizer records it (method, reference, date). Test: vendors get a Pay button that settles without moving money (`pay_invoice_test`, gateway `test`). **Live payments wait for a gateway** (Tap, Benefit or a bank's): the webhook will call `private.apply_gateway_payment`, which is idempotent on the gateway reference and checks the amount.
  - **Scheduled job `run_billing_jobs`** (pg_cron, every 10 minutes where available): reminder at half the deposit window, expiry of unpaid awards (award, deposit invoice and booth released; passed-over choices for that booth come back so the waiting requests show on the award desk; owners and managers are told how many are waiting), and any missing balance or add-on invoices. Offering the booth stays the organizer's decision on the award desk.
  - **PDF = the browser's print.** The invoice page prints as a clean A4 page with the organizer's details (app chrome hidden, always light). A server-made PDF for email attachments comes with notifications.
  - **Settings tab built** (it was a placeholder labelled M4): business details, invoice prefix, bank details, footer and payments mode.
  - **Preview:** the scheduled job doesn't run, so an unpaid deposit shows Overdue instead of expiring.

### M9 — 3D booth designer (vendor) ✅
- **Purpose: design and procurement only.** It helps the vendor picture the booth and gives contractors and suppliers something to quote from. It is **not** a virtual booth or online shop: no product listings, no online purchases, no virtual walkthrough for shoppers.
- Opens from an awarded booth (or any booth as a preview before applying).
- **Shell built from booth data:** width × depth, open sides (inline 1, corner 2, island end 3), front side, wall height 2.5 m, fascia.
- **Presets by category:** coffee, food, abaya/fashion, jewellery, beauty/perfume, kids, crafts.
- **Customise:** wall finish, floor, counter (straight / L / island), shelving, racks, mannequins, display cases, lighting mood (warm gallery / bright retail / evening), accent material, logo on fascia and/or back wall, brand colour accents.
- Modules snap to a simple grid inside the footprint; drag to move, rotate 90°.
- Real-time lighting: soft environment map, contact shadows, warm key light. Target 60fps on a mid-range phone.
- Saves as `booth_designs.config` (JSON), versioned.
- **Done when:** a vendor can go from preset to "their" booth in under 2 minutes on a phone.
- **Status (2026-12-14):** done. 130 app tests and 452 database tests pass; screenshots in `docs/screens/m9/` (vendor at 390px in light and dark, one at 1440px). In a 390px browser run the vendor opens booth A3 from the floor plan, gets the Coffee style from their category, changes walls and accent, adds and rotates a piece and saves: about 17 seconds scripted, so well inside 2 minutes by hand. Reloading brings the saved design back. A person still needs to try it on a real mid-range phone to confirm the frame rate.
- **Decisions:**
  - **One design per vendor per booth.** The designer opens it, edits it and saves it (`booth_designs`, unique on vendor and booth). Saving sends the version it started from: a save from another tab or phone is refused, never overwritten, and the vendor can load the latest.
  - **Any booth of a published event can be designed**, as a preview before applying. The page says Preview or Your booth (awarded). Entry points: "Preview in 3D" in the booth panel, "Design booth A3" on an awarded request.
  - **Config (`schemaVersion: 1`)**, checked with zod on load and save: preset, walls, floor, accent, lighting mood, logo on fascia and/or back wall, and up to 40 pieces (kind, x, z, rotation). The database checks the outline too (object, number version, modules array of at most 60, 32 KB) and fixes the event from the booth.
  - **The shell comes from the floor plan.** Width runs along the front; a side gets a 2.5 m wall where it touches another booth or the hall edge, never at the front. The fascia is a 0.3 m band on top of the walls (2.8 m overall), as on a standard shell-scheme stand, with the booth number plate.
  - **Fourteen pieces** (straight, L and island counter, back counter with glass-door fridge, shelving, wall shelf, menu board, clothes rail, mannequin, display case, table, bar stool, pendant lights, plant) with fixed contractor sizes. They snap to a 25 cm grid, stay inside the booth and turn 90°. Wall shelves, menu boards and pendants hang at a fixed height, so they only clash with pieces at the same height. Overlaps are allowed but flagged.
  - **Realism pass (2026-12-14), from the vendor's reference photos** (`docs/reference/`): the base is a standard shell-scheme stand (white panels between aluminium uprights about every metre, top and bottom rails, grey carpet, a track of spotlights, a power socket). Choosing a wall finish clads the panels. The hall is drawn around it: neighbouring booths from the floor plan (not the ones across the aisle, which would block the view), a truss roof, real shadows from a key light. Those photos are also the style reference for M10's AI render, which is where full photo realism comes from.
  - **Seven category styles plus an empty booth**, laid out as fractions of the booth so they fit 2 × 2 m to 6 × 3 m; what doesn't fit is left out. Vendor categories map to styles (Perfume → Beauty & perfume, Books → Kids, and so on).
  - **Materials are drawn in the browser** (no texture or HDR downloads): standard white panels, grey carpet, aluminium, oak, walnut, travertine, plaster, fluted plaster, linen, concrete, brass, leather, matte black, and the vendor's first brand colour, softened, as an accent. Their base colours are `--ds-mat-*` in the theme file.
  - **The logo is the vendor's uploaded file** (the cut-out if there is one), placed as it is. Without a logo the business name is written on the fascia.
  - **Performance:** three.js loads only when the designer opens (272 KB gzipped). The scene draws only when something changes, light comes from a small built-in environment, the booth's spotlights and one shadow-casting key light (a smaller shadow map on phones).
  - **Spec tab for contractors:** booth size, walls, fascia, finishes and a list of pieces with sizes. "Download image" saves the view with a band carrying the reference-only note.

### M10 — AI render
- "Render" captures the 3D view (PNG) and sends it, plus a prompt built from the design config, to an Edge Function → image model with the capture as the reference image.
- The logo is **not** generated: the fascia is left as a clean panel and the real logo is composited server-side onto it afterwards (projected from the known fascia position in the capture).
- **Allowance: 3 free renders per vendor per event,** then paid packs (see §4). Each render is one image, so the vendor can tweak the 3D scene between renders.
- Gallery of renders per design; share link for organizer and contractor; download.
- Disclaimer shown before the first render and on every download (see §5).
- **Done when:** the same 3D layout renders recognisably as that layout 3 times out of 3.

### M11 — Run the event
- Messages on every status change (email, then WhatsApp templates); broadcast by section or category.
- Vendor pack, load-in slots, QR booth pass, staff check-in screen.
- **Staff passes (added 2026-12-13):** the organizer issues named passes for an event: their own staff (door, info desk, security, cleaning) and each vendor's booth staff, with a per-vendor limit the organizer sets. Each pass has a QR code, a role, valid days and an optional time window; vendors add their staff names from the booth page; passes can be revoked. The check-in screen scans booth and staff passes alike and logs entries. Data: an `event_passes` table (event, holder name, role, vendor or null, valid from/to, revoked_at, token) with RLS: vendors manage their own staff passes, org members manage all, door staff can only look a pass up by token.
- Visitor map (read-only plan with vendor names).
- Reports: occupancy, revenue, category mix, payments due.

**Later:** mall tier (multi-organizer), recurring markets, revenue-share reports, GCC payments and VAT.

**Next after M10 (procurement):** turn a booth design into a parts list (counters, shelving, lighting, printing, flooring) from the modules in `booth_designs.config`, and send it with the renders as a quote request to contractors and suppliers (DesignEase first).

**Out of scope (on hold):** virtual booths or virtual event walkthroughs, vendor product catalogues, online purchasing from vendors.

---

## 4. AI render costs

Using a Gemini image model through the API, at 2K:

| Model | Approx. cost per image |
|---|---|
| Nano Banana 2.1 (gemini 3.1 flash image, current) | ~US$0.05 |
| Nano Banana 2 (older) | ~US$0.10 |
| Nano Banana 2 Lite (1K) | ~US$0.034 |

- **3 free renders ≈ US$0.15–0.30 per vendor.** Negligible next to a BHD 120+ booth.
- Paid packs, suggested: 5 renders for BHD 2, 15 for BHD 5. Gross margin stays above 80% even at the older model's price.
- Verify current prices on Google's Gemini API pricing page before launch. Log every render's model, resolution and cost in `booth_renders`.

---

## 5. Disclaimer copy

> **For visual reference only.** Booth previews and renders are concept images to help you picture your booth and share the idea with your contractor. They are not architectural or technical drawings, are not to scale, and are not a guarantee of how the finished booth will look. Final dimensions, materials, construction and compliance with venue and mall rules are the responsibility of the vendor and their contractor.

Short version for buttons and downloads: *"Concept image for reference only. Not a technical drawing."*

---

## 6. Open decisions

- [x] Repo setup: **Option B (standalone)**, decided 2026-12-13
- [ ] Payment gateway for BenefitPay + cards with payment links
- [ ] Product name: **not "Lamah"** (decided 2026-12-13). Working name "Booths" until chosen; the name is one string (`brand.name` in `src/i18n/locales/en.json`). "Lamah Events" stays only as a sample organizer in the demo data.
- [ ] Arabic at launch or in phase 2
- [ ] Paid render pack prices
- [ ] Who owns the vendor pool (per organizer vs shared network). M1's access rules work for either.
- [ ] SMS / WhatsApp provider for phone sign-in codes
- [ ] Vendor names on the map before the event: shown to other vendors, or only after
- [ ] Default booking mode, and the standard refund and cancellation terms
- [x] Floor plan editor: freeform tools (Row, Island, Single, Zone) plus "start from a brief", decided 2026-12-13
