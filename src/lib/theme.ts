/**
 * Theme preference: light, dark, or follow the system. The CSS lives in
 * src/styles/themes/souqos.css; this only sets <html data-theme>.
 */
export const THEME_PREFS = ['light', 'dark', 'system'] as const
export type ThemePref = (typeof THEME_PREFS)[number]
export type ThemeName = 'souqos' | 'souqos-dark'

const KEY = 'souqos.theme'

export function getThemePref(): ThemePref {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(KEY)
  } catch {
    // unavailable in sandboxed previews
  }
  return (THEME_PREFS as readonly string[]).includes(saved ?? '') ? (saved as ThemePref) : 'light'
}

function systemDark() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

export function resolveTheme(pref: ThemePref): ThemeName {
  return pref === 'dark' || (pref === 'system' && systemDark()) ? 'souqos-dark' : 'souqos'
}

let unwatch: (() => void) | null = null

export function applyTheme(pref: ThemePref = getThemePref()) {
  const set = () => {
    const name = resolveTheme(pref)
    document.documentElement.dataset.theme = name
    // The browser bar follows the page canvas of whichever theme is active.
    const canvas = getComputedStyle(document.documentElement).getPropertyValue('--ds-canvas').trim()
    if (canvas) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', canvas))
  }
  set()
  unwatch?.()
  unwatch = null
  if (pref === 'system' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener?.('change', set)
    unwatch = () => mq.removeEventListener?.('change', set)
  }
  try {
    localStorage.setItem(KEY, pref)
  } catch {
    // storage may be unavailable (private mode, sandboxed preview); the theme still applies for this visit
  }
}
