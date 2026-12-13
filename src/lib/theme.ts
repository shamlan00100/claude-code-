/** Available themes — one CSS file each in src/styles/themes. The first is the default. */
export const THEMES = ['lamah', 'neutral'] as const
export type ThemeName = (typeof THEMES)[number]

const KEY = 'lamah.theme'

export function getTheme(): ThemeName {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(KEY)
  } catch {
    // unavailable in sandboxed previews
  }
  return (THEMES as readonly string[]).includes(saved ?? '') ? (saved as ThemeName) : THEMES[0]
}

export function applyTheme(theme: ThemeName = getTheme()) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // storage may be unavailable (private mode, sandboxed preview); the theme still applies for this visit
  }
}
