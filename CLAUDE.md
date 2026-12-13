# CLAUDE.md — SOUQOS

Read `PLAN.md` first. Work milestone by milestone (M0 → M11); finish the acceptance check of one before starting the next. At the start of each milestone, write a short plan in the PR/commit description and list what you'll change.

## Product in one line
Organizers draw a mall pop-up floor plan once; vendors pick, pay for and design their booth from a link.

## Stack
Vite + React + TypeScript + Tailwind v4 + shadcn/ui · Supabase (standalone repo, migrations in `supabase/migrations`) · @react-three/fiber + drei for 3D · SVG for floor plans.

## Non-negotiables
- **RLS on every table.** Vendors read only their own applications, invoices, documents and designs. Org members see only their organization. Add an RLS test for every new table.
- **Money is integer fils** (1 BHD = 1000 fils). Format with 3 decimals: `120.000 BHD`. Never floats.
- **Awarding is one DB function** (`award_booth`) that checks caps, writes the award, cascades other requesters and creates the invoice in one transaction. Never award from the client.
- **Invoices are immutable.** Changes produce credit notes or new invoices. Numbering is sequential per organization.
- **Booth numbers lock on publish.** New booths after publish take the next free number; never renumber.
- **AI keys stay server-side.** Image generation only runs in Edge Functions; meter every render in `booth_renders` (model, resolution, cost, user, event).
- **The logo is never AI-generated.** It is composited onto the fascia after the render, from the vendor's uploaded file.
- Every render and download shows the reference-only disclaimer from PLAN.md §5.

## Design rules
- Components use semantic tokens only (`bg-surface`, `text-fg-muted`, `border-line`, `bg-primary`…). Colours, fonts and radii live in one theme file (`src/styles/themes/`); see `docs/design-system.md`. No raw hex or palette names in components (lint enforces it). The brand guide is `docs/SOUQOS-DESIGN.md`; the theme is `src/styles/themes/souqos.css` (light and dark).
- Headings in Plus Jakarta Sans 700, UI in Inter, numbers `tabular-nums`. The logo only through `src/components/brand/Logo.tsx`.
- Mobile-first: every vendor screen must work at 390px. Touch targets ≥ 44px.
- Arabic-ready: logical CSS properties only (`ms-`, `me-`, `ps-`, `pe-`, `start`, `end`); all strings through i18n.
- Calm and precise: generous spacing, thin borders, soft shadows, no gradients, no emoji. Green is reserved for the primary action, success, selection and the lit booth; never a page or card background. The vendor's own brand colours appear only inside their booth.
- Real buttons, links and labelled inputs; visible focus (green ring); text contrast ≥ 4.5:1.

## 3D booth designer
- For design and procurement only (vendor visualisation + contractor/supplier reference). Do not build virtual booths, product catalogues or online purchasing; those are on hold.
- Build the shell from booth data (width, depth, open sides, front side, 2.5 m walls, fascia). Units are metres.
- Muted PBR materials only (oak, walnut, travertine, fluted plaster, linen, brass, matte black); brand colour may tint accents.
- Soft environment lighting + contact shadows; target 60fps on a mid-range phone; lazy-load the 3D bundle.
- Save state as JSON in `booth_designs.config`; schema-validate it (zod) on load and save.

## Conventions
- Feature folders: `src/features/<area>/` (floor-plan, booking, award-desk, invoices, booth-designer, onboarding).
- Data access through typed hooks per feature; generated Supabase types.
- Schema changes are new files in `supabase/migrations/`; every new table gets a rule in `tests/db/rls-matrix.test.ts` (the test fails otherwise). Seed changes go in `scripts/gen-seed.mjs`, never in `seed.sql` by hand.
- Dates stored UTC, shown in Asia/Bahrain.
- Seed data = the "Lamah Winter Market" sample from the prototype ("Lamah Events" is a sample organizer, not the product name); keep it working as the demo.

## Before marking a milestone done
- Typecheck and lint clean; `npm test` and `npm run test:db` pass (RLS tests included).
- Rebuild and republish the preview (`npm run build:preview`, artifact "SOUQOS — app preview").
- Check the vendor screens at 390px and the organizer screens at 1440px, in light and dark.
- Update PLAN.md: tick the milestone, note any decision made.
