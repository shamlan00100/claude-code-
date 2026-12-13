# SOUQOS — Design system and rebrand guide

**For:** Claude Code, working in the Booths repo (current preview: "Booths — app preview").
**Goal:** rebrand the app from "Booths" (warm ivory, Cormorant serif, champagne) to **SOUQOS** (ink navy, mist, signal green, Plus Jakarta Sans), with light and dark themes, without rewriting components.

The app already styles everything through semantic `--ds-*` tokens and Tailwind utilities (`bg-surface`, `text-fg-muted`, `border-line`, `rounded-card`, `font-display`…). **Most of this rebrand is new token values plus a new font and logo.** Component changes are limited to the list in §8.

Files that come with this guide:

| File | Put it at |
|---|---|
| `brand/Logo.tsx` | `src/components/brand/Logo.tsx` |
| `brand/souqos-mark.svg` | `public/brand/souqos-mark.svg` |
| `brand/souqos-icon.svg` | `public/brand/souqos-icon.svg` |
| `brand/favicon.svg` | `public/favicon.svg` |

---

## 1. Brand in one paragraph

SOUQOS is the operating system for markets and pop-ups. The mark is a **U drawn as a small floor plan**: an aisle across the top, two booths below, **one booth lit green**. That lit booth is the brand idea ("your spot, sorted") and it is the **only** place the brand green is used decoratively. Everything else is calm: ink navy, cool mist greys, white, with green reserved for the primary action, success and the vendor's own selection.

---

## 2. Colour

### 2.1 Palette (raw values; never used directly in components)

| Token | Hex | Notes |
|---|---|---|
| `--palette-ink-950` | #0B1220 | Brand ink. Dark canvas, light-mode text and primary buttons |
| `--palette-ink-900` | #111A2B | Dark surface |
| `--palette-ink-800` | #1A2433 | Dark muted surface, icon tile on dark |
| `--palette-ink-700` | #2A3547 | Dark borders |
| `--palette-slate-500` | #5E6878 | Disabled / tertiary text |
| `--palette-slate-400` | #8A94A6 | Muted text on dark |
| `--palette-slate-300` | #C3CAD4 | Strong light borders |
| `--palette-slate-200` | #D5DBE2 | Light borders |
| `--palette-mist-100` | #E9EDF1 | Light muted surface |
| `--palette-mist-50` | #F4F6F8 | Light canvas |
| `--palette-paper` | #F5F7FA | Off-white text/marks on dark |
| `--palette-green-400` | #4ADE9B | Green text on dark |
| `--palette-green-500` | #1FC77E | Brand green on dark; lit booth; dark-mode primary |
| `--palette-green-600` | #12A86A | Brand green on light (fills, large text only) |
| `--palette-green-700` | #0B7A4C | Green **text** on light (5.4:1 on white) |
| `--palette-amber-500` | #F5A524 | Warning on dark |
| `--palette-amber-700` | #B45309 | Warning text on light |
| `--palette-red-400` | #F0605A | Danger on dark |
| `--palette-red-600` | #C2362B | Danger on light |

### 2.2 Semantic tokens (what components use)

These keep the **existing token names**, so every current utility class picks up the new brand automatically. Three new tokens are added (marked NEW).

| Token | Light (`souqos`) | Dark (`souqos-dark`) | Used for |
|---|---|---|---|
| `--ds-canvas` | mist-50 #F4F6F8 | ink-950 #0B1220 | Page background |
| `--ds-surface` | #FFFFFF | ink-900 #111A2B | Cards, panels, inputs |
| `--ds-muted` | mist-100 #E9EDF1 | ink-800 #1A2433 | Subtle fills, table stripes, taken booths |
| `--ds-line` | slate-200 #D5DBE2 | ink-700 #2A3547 | Borders, dividers |
| `--ds-fg` | ink-950 #0B1220 | paper #F5F7FA | Body text, headings |
| `--ds-fg-muted` | #4A5465 | slate-400 #8A94A6 | Secondary text (≥ 5.6:1 both themes) |
| `--ds-primary` | ink-950 #0B1220 | green-500 #1FC77E | Primary buttons |
| `--ds-on-primary` | #FFFFFF | ink-950 #0B1220 | Text on primary |
| `--ds-accent` | green-600 #12A86A | green-500 #1FC77E | Selection, focus ring, active tab bar, lit booth |
| `--ds-accent-2` | green-700 #0B7A4C | green-400 #4ADE9B | Green **text** and links |
| `--ds-success` | green-700 #0B7A4C | green-400 #4ADE9B | Paid, confirmed, awarded |
| `--ds-danger` | red-600 #C2362B | red-400 #F0605A | Errors, overdue, clashes |
| `--ds-warning` NEW | amber-700 #B45309 | amber-500 #F5A524 | Deposit due, expiring, caps reached |
| `--ds-brand-ink` NEW | #0B1220 | #1A2433 | Icon tile background |
| `--ds-brand-paper` NEW | #F5F7FA | #F5F7FA | Mark on the icon tile |
| `--ds-brand-green` NEW | #12A86A | #1FC77E | The lit booth in the logo |
| `--ds-brand-green-text` NEW | #12A86A | #1FC77E | "OS" in the wordmark (large text, ≥ 3:1) |

**Rules**
- Green is never a page or card background. It appears on: the primary button in dark mode, the lit booth, selected booths on the floor plan, focus rings, success states, the "OS" in the logo.
- Green text on light uses `accent-2` (#0B7A4C), never #12A86A, which is only 3.1:1 on white.
- Status always pairs colour with a word or icon (Paid / Due / Overdue), never colour alone.

### 2.3 Floor-plan booth tokens (NEW)

| Token | Light | Dark | State |
|---|---|---|---|
| `--ds-booth-open-bg` / `-border` | #FFFFFF / #C3CAD4 | #111A2B / #2A3547 | Available |
| `--ds-booth-prime-bg` / `-border` | #FFF7E8 / #B45309 | #2A2212 / #F5A524 | Prime |
| `--ds-booth-taken-bg` / `-fg` | #E9EDF1 / #5E6878 | #1A2433 / #8A94A6 | Taken |
| `--ds-booth-selected-bg` / `-fg` | #1FC77E / #0B1220 | #1FC77E / #0B1220 | Yours / selected (same as the logo's lit booth) |
| `--ds-booth-front` | #0B1220 | #F5F7FA | Thick front edge |
| `--ds-booth-focus` | 0 0 0 3px #1FC77E66 | same | Selected booth halo |

Category dots (coffee, food, etc.) keep their existing hues.

**The 3D booth designer is exempt from the UI palette.** Its materials stay warm and muted (oak, travertine, linen, brass), and the vendor's own logo and colours appear as uploaded. Only the designer's surrounding UI (panels, buttons) uses SOUQOS tokens.

---

## 3. Typography

| Role | Family | Weight | Notes |
|---|---|---|---|
| Brand (logo only) | Plus Jakarta Sans | 800 | `--ds-font-brand` |
| Display (h1–h3, big numbers) | Plus Jakarta Sans | 700 | `--ds-font-display`, letter-spacing −0.02em |
| UI and body | Inter Variable | 400 / 500 / 600 | `--ds-font-sans`, already installed |
| Numbers | Inter, `font-variant-numeric: tabular-nums` | | Prices (BHD 3 decimals), booth IDs, counts |
| Arabic (when added) | IBM Plex Sans Arabic | 400–700 | Pairs with Inter |

Install: `npm i @fontsource/plus-jakarta-sans` and import `700.css` and `800.css` (latin + latin-ext only). **Remove** `@fontsource/cormorant-garamond` and every import of it.

**Type scale** (keep Tailwind's sizes; change only what headings use):

| Use | Size / line-height | Font |
|---|---|---|
| Page title (h1) | 36 / 40 (mobile 28 / 34) | display 700 |
| Section (h2) | 24 / 30 | display 700 |
| Card title (h3) | 18 / 24 | display 700 |
| Body | 15 / 22 (mobile 16 / 24) | sans 400 |
| Small / meta | 13 / 18 | sans 500 |
| Overline label | 11 / 16, uppercase, +0.12em | sans 600 |
| KPI number | 30 / 34 | display 700, tabular |

---

## 4. Shape, elevation, motion

| Token | Value (both themes unless noted) |
|---|---|
| `--ds-radius-card` | 12px |
| `--ds-radius-control` | 10px |
| `--ds-radius-chip` | 999px |
| `--ds-radius-booth` NEW | 6px |
| `--ds-shadow-raised` | light: `0 1px 2px rgba(11,18,32,.06), 0 8px 24px -12px rgba(11,18,32,.18)` · dark: `0 0 0 1px #2A3547, 0 12px 32px -16px rgba(0,0,0,.6)` |
| `--ds-focus` NEW | `0 0 0 2px var(--ds-canvas), 0 0 0 4px var(--ds-accent)` |
| `--ds-ease` | `cubic-bezier(.22,1,.36,1)` (unchanged) |
| `--ds-duration` | 180ms |

Spacing stays on the 4px Tailwind scale. Look: flat surfaces, 1px borders, no gradients, no glows, and shadows only on raised panels (dialogs, popovers, the booth panel).

---

## 5. The tokens file

Replace the `warm` and `neutral` theme blocks in the global CSS with the block below. Keep `@theme` mappings as they are, adding mappings for the NEW tokens: `--color-warning`, `--radius-booth`, `--font-brand`.

```css
:root,
[data-theme="souqos"] {
  color-scheme: light;
  --palette-ink-950:#0B1220; --palette-ink-900:#111A2B; --palette-ink-800:#1A2433; --palette-ink-700:#2A3547;
  --palette-slate-500:#5E6878; --palette-slate-400:#8A94A6; --palette-slate-300:#C3CAD4; --palette-slate-200:#D5DBE2;
  --palette-mist-100:#E9EDF1; --palette-mist-50:#F4F6F8; --palette-paper:#F5F7FA;
  --palette-green-400:#4ADE9B; --palette-green-500:#1FC77E; --palette-green-600:#12A86A; --palette-green-700:#0B7A4C;
  --palette-amber-500:#F5A524; --palette-amber-700:#B45309; --palette-red-400:#F0605A; --palette-red-600:#C2362B;

  --ds-canvas:var(--palette-mist-50); --ds-surface:#FFFFFF; --ds-muted:var(--palette-mist-100); --ds-line:var(--palette-slate-200);
  --ds-fg:var(--palette-ink-950); --ds-fg-muted:#4A5465;
  --ds-primary:var(--palette-ink-950); --ds-on-primary:#FFFFFF;
  --ds-accent:var(--palette-green-600); --ds-accent-2:var(--palette-green-700);
  --ds-success:var(--palette-green-700); --ds-danger:var(--palette-red-600); --ds-warning:var(--palette-amber-700);
  --ds-brand-ink:var(--palette-ink-950); --ds-brand-paper:var(--palette-paper);
  --ds-brand-green:var(--palette-green-600); --ds-brand-green-text:var(--palette-green-600);

  --ds-booth-open-bg:#FFFFFF; --ds-booth-open-border:var(--palette-slate-300);
  --ds-booth-prime-bg:#FFF7E8; --ds-booth-prime-border:var(--palette-amber-700);
  --ds-booth-taken-bg:var(--palette-mist-100); --ds-booth-taken-fg:var(--palette-slate-500);
  --ds-booth-selected-bg:var(--palette-green-500); --ds-booth-selected-fg:var(--palette-ink-950);
  --ds-booth-front:var(--palette-ink-950);

  --ds-font-brand:"Plus Jakarta Sans", "Inter Variable", ui-sans-serif, system-ui, sans-serif;
  --ds-font-display:"Plus Jakarta Sans", "Inter Variable", ui-sans-serif, system-ui, sans-serif;
  --ds-font-display-weight:700;
  --ds-font-sans:"Inter Variable", ui-sans-serif, system-ui, sans-serif;

  --ds-radius-card:12px; --ds-radius-control:10px; --ds-radius-chip:999px; --ds-radius-booth:6px;
  --ds-shadow-raised:0 1px 2px rgba(11,18,32,.06), 0 8px 24px -12px rgba(11,18,32,.18);
  --ds-focus:0 0 0 2px var(--ds-canvas), 0 0 0 4px var(--ds-accent);
  --ds-ease:cubic-bezier(.22,1,.36,1); --ds-duration:180ms;
}

[data-theme="souqos-dark"] {
  color-scheme: dark;
  --ds-canvas:var(--palette-ink-950); --ds-surface:var(--palette-ink-900); --ds-muted:var(--palette-ink-800); --ds-line:var(--palette-ink-700);
  --ds-fg:var(--palette-paper); --ds-fg-muted:var(--palette-slate-400);
  --ds-primary:var(--palette-green-500); --ds-on-primary:var(--palette-ink-950);
  --ds-accent:var(--palette-green-500); --ds-accent-2:var(--palette-green-400);
  --ds-success:var(--palette-green-400); --ds-danger:var(--palette-red-400); --ds-warning:var(--palette-amber-500);
  --ds-brand-ink:var(--palette-ink-800); --ds-brand-green:var(--palette-green-500); --ds-brand-green-text:var(--palette-green-500);

  --ds-booth-open-bg:var(--palette-ink-900); --ds-booth-open-border:var(--palette-ink-700);
  --ds-booth-prime-bg:#2A2212; --ds-booth-prime-border:var(--palette-amber-500);
  --ds-booth-taken-bg:var(--palette-ink-800); --ds-booth-taken-fg:var(--palette-slate-400);
  --ds-booth-front:var(--palette-paper);

  --ds-shadow-raised:0 0 0 1px var(--palette-ink-700), 0 12px 32px -16px rgba(0,0,0,.6);
}
```

Headings: wherever `font-display` is applied, also apply `letter-spacing:-0.02em` and `font-weight:var(--ds-font-display-weight)`. Cormorant needed neither.

---

## 6. Logo

Use the components in `Logo.tsx`; never re-draw the mark or use a PNG in the app.

| Component | Where |
|---|---|
| `<SouqosLockup size={22} />` | App header (organizer and vendor), sign-in screen (`size={28} tagline`) |
| `<SouqosWordmark size={64} withMarkU />` | Marketing hero, empty sign-in splash, invoice PDF header |
| `<SouqosIcon size={40} />` | Collapsed sidebar, notifications, avatar fallback for "SOUQOS" system messages |
| `<SouqosMark />` | Loading state (the lit booth may pulse: opacity 0.6↔1, 1.2s, off under reduced motion) |
| `favicon.svg` | `<link rel="icon" href="/favicon.svg" type="image/svg+xml">` |

**Usage rules**
- Clear space around any logo = the height of the lit booth cell (about 0.22 × cap height) on all sides.
- Minimum sizes: wordmark with booth-U ≥ 48px font size; plain wordmark ≥ 16px; icon ≥ 16px (the simple mark is used automatically below 48px).
- Allowed colourways only: ink mark with green booth on light; paper mark with green booth on ink; white mark with ink booth on green (marketing only).
- Don't recolour the lit booth, stretch the U, add effects (glow, bevel, gradient), or set the wordmark in another font.
- "OS" is always green; "SOUQ" is always `--ds-fg`.

**PWA and meta**
- `<title>SOUQOS</title>`, `meta name="theme-color"` → `#0B1220` (dark) / `#F4F6F8` (light) using media queries.
- Generate `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` from `souqos-icon.svg` with a one-off script (e.g. `sharp`), and update `manifest.webmanifest` (`name: "SOUQOS"`, `background_color: "#0B1220"`).

---

## 7. Components (how each should look)

| Component | Spec |
|---|---|
| Primary button | `bg-primary text-on-primary`, height 44, radius control, 600 weight, 15px. Hover: 8% lighter (light) / 8% darker (dark). |
| Secondary button | `bg-surface border border-line text-fg`; hover `bg-muted`. |
| Ghost button | transparent, `text-fg-muted`, hover `bg-muted text-fg`. |
| Destructive | `bg-danger text-white`, only inside confirm dialogs. |
| Accent CTA (marketing, vendor "Send request") | `bg-[--ds-brand-green] text-[--palette-ink-950]` in both themes. |
| Input / select | height 44, `bg-surface border-line`, radius control; focus: `--ds-focus` shadow, border `accent`; label above, 13/500. |
| Card | `bg-surface border border-line rounded-card`, padding 20 (24 desktop); no shadow unless raised. |
| Chip / filter pill | height 32, radius chip; off = `border-line text-fg-muted`; on = `bg-fg text-canvas`. |
| Status badge | 11/600 uppercase +0.06em, radius chip, 10% tint background + solid text of the status token. |
| Tabs | text tabs with a 2px `accent` bar under the active one. Segmented control on dark headers. |
| Table | header 11/600 uppercase `text-fg-muted`, rows 52px, `border-b border-line`, numbers right-aligned tabular. |
| KPI tile | overline label + 30px display number + 13px delta in success/danger. |
| Booth tile (floor plan) | radius booth, 1.5px border, 5px front edge `--ds-booth-front`; selected = `--ds-booth-selected-*` + halo; filtered-out = opacity .25. |
| Toast | `bg-fg text-canvas`, radius card, left 8px green dot for success. |
| Empty state | `SouqosMark` 48px in `text-line` with the lit booth, one line + one button. |

App header: `bg-[--palette-ink-950]` in **both** themes (brand bar), lockup in paper + green, nav as segmented control (`bg-[--palette-ink-800]`, active `bg-surface text-fg` in light / `bg-[--palette-ink-700]` in dark).

---

## 8. Migration steps (do in order, commit after each)

1. **Fonts:** add Plus Jakarta Sans 700/800, remove Cormorant Garamond (package, imports, preload links).
2. **Tokens:** replace the `warm` / `neutral` blocks with §5; add the NEW tokens to `@theme` (`--color-warning`, `--color-brand-green`, `--radius-booth`, `--font-brand`).
3. **Theme switch:** default `data-theme="souqos"`. The style guide's theme switcher becomes **Light / Dark / System** (System follows `prefers-color-scheme`; remember the choice in localStorage). Remove the warm/neutral options.
4. **Logo:** add `Logo.tsx`, SVGs, favicon, PWA icons; replace every "Booths" logo/text in the header, sign-in, emails and invoice PDF.
5. **Rename:** "Booths" → "SOUQOS" in `<title>`, meta description, manifest, email sender name, PDF footer ("Powered by SOUQOS"), i18n strings. Leave organizer-facing event names alone.
6. **Headings:** apply display letter-spacing/weight (§5 note). Check any heading that relied on Cormorant's narrow width for fit.
7. **Hard-coded colours:** `grep -rnE "#[0-9a-fA-F]{3,8}|rgb\(" src` and replace each with a token. Expected hits: floor-plan booth colours, chart colours, PDF styles.
8. **Floor plan:** switch booth fills, borders, front edge and selection to the booth tokens (§2.3).
9. **Components:** apply the §7 specs where they differ (chips "on" state, tabs bar, status badges, toasts, empty states).
10. **Style guide page:** update it to show the new palette (both themes), type scale, components and the logo set; it is the visual check for this work.

## 9. Done when

- [ ] No Cormorant, champagne, ivory or oak value remains in `src` (outside the 3D booth materials).
- [ ] Every screen renders correctly in Light and Dark at 390px and 1440px.
- [ ] Contrast: body and muted text ≥ 4.5:1, large text and UI borders ≥ 3:1 in both themes (values above are pre-checked).
- [ ] Focus is visible on every control (green ring).
- [ ] Favicon, PWA icons and tab title show SOUQOS.
- [ ] The floor plan's selected booth looks like the logo's lit booth.
- [ ] Update `CLAUDE.md` §Design rules and `PLAN.md` §2 to point to this file instead of the old warm palette.
