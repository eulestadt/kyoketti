/** True when the app is running as an installed PWA / standalone window. */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  if (nav.standalone) return true
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true
    if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return true
    if (window.matchMedia('(display-mode: minimal-ui)').matches) return true
  } catch {
    /* ignore */
  }
  return false
}

/**
 * Chrome intercepts Cmd/Ctrl+N in a normal browser tab (new window).
 * Installed/standalone can bind it; the browser tab uses an alternate.
 */
export function newNoteHotkey(installedApp = isStandaloneApp()): string {
  return installedApp ? 'Mod+N' : 'Mod+Alt+N'
}
