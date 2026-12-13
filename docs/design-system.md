# Design system: SOUQOS

The brand guide is [`SOUQOS-DESIGN.md`](./SOUQOS-DESIGN.md): palette, type, logo rules and how each
component should look. This page explains how the code applies it.

The app has no colours, fonts or radii of its own. Every component asks for a **role**
(`bg-surface`, `text-fg-muted`, `border-line`, `bg-primary`…). The **theme file** says what each
role looks like, in light and in dark.

```
src/styles/
  tokens.css            roles → Tailwind utilities (rarely changes)
  themes/souqos.css     palette, light roles on :root, dark roles on [data-theme='souqos-dark'], fonts, radii
  index.css             imports Tailwind, tokens and the theme
src/lib/theme.ts        Light / Dark / System preference (saved in localStorage)
src/components/brand/   Logo.tsx: SouqosMark, SouqosIcon, SouqosWordmark, SouqosLockup
public/                 favicon.svg, brand/*.svg, PWA icons, manifest.webmanifest
```

## Light, dark and system

`applyTheme(pref)` sets `<html data-theme>` to `souqos` or `souqos-dark`. "System" follows
`prefers-color-scheme` and updates when it changes. The browser bar colour (`theme-color`) follows
the active canvas. The style guide at `/design` has the switch; it is the visual check for any
token change.

## Roles

| Role | Used for |
| --- | --- |
| `canvas` | Page background |
| `surface` | Cards, inputs, sheets |
| `muted` | Quiet fills, selected nav item, table stripes |
| `line` | Borders and dividers |
| `fg` / `fg-muted` | Text / secondary text |
| `primary` / `on-primary` | Primary buttons (ink in light, green in dark) |
| `accent` | Focus ring, selection, active tab bar (fills only; never text on light) |
| `accent-2` | Green text and links |
| `success` / `warning` / `danger` | Paid, confirmed / due, expiring, caps reached / errors, overdue, clashes |
| `bar`, `on-bar`, `on-bar-muted`, `bar-track` | The ink brand bar at the top of every app screen, in both themes |
| `brand-ink`, `brand-paper`, `brand-green`, `brand-green-text`, `brand-lit`, `on-brand-green` | Logo, and the green call to action (`Button variant="accent"`) |
| `booth-open`, `booth-prime`, `booth-taken`, `booth-selected` (+ `-line`, `-fg`), `booth-front` | Floor-plan booths. Selected = the logo's lit booth |

Green is never a page or card background. Status always pairs colour with a word.

Fonts: `font-brand` (logo only), `font-display` (headings, Plus Jakarta Sans 700, −0.02em) and
`font-sans` (Inter). Shape: `rounded-card`, `rounded-control`, `rounded-chip`, `rounded-booth`,
`shadow-raised`.

## Changing it

- New values: edit `themes/souqos.css` only.
- A new role: add `--ds-<role>` in the theme (both blocks if it differs in dark), `--color-<role>`
  in `tokens.css`, and a swatch in `src/app/DesignPage.tsx`.
- Check contrast in both themes: body and muted text ≥ 4.5:1, large text and borders ≥ 3:1.

## Guard rails

- Tailwind's default palette is switched off, so `bg-blue-500` produces nothing.
- ESLint rejects raw hex values and palette names in components, and physical left/right
  utilities (use `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-` so Arabic works).
- The brand name lives in `brand.name` in `src/i18n/locales/en.json`; the logo only in `Logo.tsx`.
  Never redraw the mark elsewhere or use a PNG of it in the app.
- The 3D booth designer keeps its warm, muted materials, and the vendor's own colours and logo are
  data, not theme: they apply inside the booth only.
