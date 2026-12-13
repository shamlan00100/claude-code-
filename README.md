# Lamah Booths

Organizers draw a mall pop-up floor plan once; vendors pick, pay for and design their booth from a link.

Read `PLAN.md` (milestones, design system) and `CLAUDE.md` (rules) first.

## Run it

```sh
npm install
npm run dev          # http://localhost:5173
```

With no `.env.local`, the dev server uses a local stand-in for auth: any phone or email works and the code is `123456`.

To use a real backend, copy `.env.example` to `.env.local` and fill in your Supabase URL and anon key. For a local stack, `npx supabase start` (Docker) uses `supabase/config.toml`: phone `+973 3612 3456` signs in with code `123456`.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Layout

- `src/app` — router, landing page
- `src/features/<area>` — auth, org (organizer shell), vendor (vendor shell); later floor-plan, booking, award-desk, invoices, booth-designer, onboarding
- `src/components/ui` — restyled shadcn components
- `src/lib` — money (integer fils), dates (Asia/Bahrain), phone (E.164)
- `src/i18n` — all UI strings
- `supabase/` — local stack config; migrations from M1
