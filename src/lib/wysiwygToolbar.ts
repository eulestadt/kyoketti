export const WYSIWYG_TOOLBAR_KEY = 'kyoketti.wysiwygToolbar'
export const WYSIWYG_TOOLBAR_EVENT = 'kairos:wysiwyg-toolbar'

export function loadWysiwygToolbarVisible(): boolean {
  try {
    const raw = localStorage.getItem(WYSIWYG_TOOLBAR_KEY)
    if (raw === null) return true
    return raw !== '0'
  } catch {
    return true
  }
}

export function setWysiwygToolbarVisible(visible: boolean) {
  try {
    localStorage.setItem(WYSIWYG_TOOLBAR_KEY, visible ? '1' : '0')
  } catch {
    /* ignore */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WYSIWYG_TOOLBAR_EVENT, { detail: visible }))
  }
}

export function toggleWysiwygToolbar(): boolean {
  const next = !loadWysiwygToolbarVisible()
  setWysiwygToolbarVisible(next)
  return next
}
