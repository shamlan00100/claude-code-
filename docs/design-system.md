# Design system: how to swap it

The app has no colours, fonts or radii of its own. Every component asks for a **role**
(`bg-surface`, `text-fg-muted`, `border-line`, `bg-primary`…). A **theme file** says what
each role looks like. A new brand or design system is a new theme file — no component changes.

```
src/styles/
  tokens.css          roles → Tailwind utilities (rarely changes)
  themes/lamah.css    the current look: palette, fonts, radii, shadow, motion
  themes/neutral.css  a plain sample that proves the swap works
  index.css           imports Tailwind, tokens and themes
```

## Adopt a new design system

1. Copy `src/styles/themes/lamah.css` to `src/styles/themes/<name>.css`.
2. Change the values: palette, the role mapping (`--ds-*`), fonts (add the `@fontsource` import
   or `@font-face` at the top), radii, shadow, easing.
3. Make it the default: in `src/styles/index.css` import it first, and use `:root, [data-theme='<name>']`
   as its selector (and drop `:root` from the old one). Add the name to `THEMES` in `src/lib/theme.ts`.
4. Open `/design` (the style guide) and switch to it. Every screen uses the same tokens, so what
   looks right there looks right everywhere.
5. Check contrast: `fg-muted` on `canvas` and `on-primary` on `primary` must be at least 4.5:1.

If the new system needs a role the app doesn't have (say a second surface level), add it in three
places: `--ds-<role>` in every theme, `--color-<role>` in `tokens.css`, and a swatch in
`src/app/DesignPage.tsx`.

## Roles

| Role | Used for |
| --- | --- |
| `canvas` | Page background |
| `surface` | Cards, inputs, sheets |
| `muted` | Quiet fills, selected nav item |
| `line` | Borders and dividers |
| `fg` / `fg-muted` | Text / secondary text |
| `primary` / `on-primary` | Primary buttons and the text on them |
| `accent` | Focus ring, selection, highlights (never body text) |
| `accent-2` | Secondary accent |
| `success` / `danger` | Paid, confirmed / overdue, clashes, errors |

Fonts: `font-display` (headings) and `font-sans` (UI). Shape: `rounded-card`, `rounded-control`,
`rounded-chip`, `shadow-raised`.

## Guard rails

- Tailwind's default palette is switched off, so `bg-blue-500` produces nothing.
- ESLint rejects raw hex values and palette names in components, and physical left/right
  utilities (use `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-` so Arabic works).
- The brand name lives in one string: `brand.name` in `src/i18n/locales/en.json`, shown by
  `src/components/layout/Wordmark.tsx`. Swap that component for a logo when there is one.
- The vendor's own brand colours (booth designer, M9) are data, not theme: they apply inside the
  booth only.
