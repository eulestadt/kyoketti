/** Snapshot the contenteditable selection if it lives inside `root`. */
export function captureEditableRange(root: HTMLElement | null): Range | null {
  if (!root) return null
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  try {
    return range.cloneRange()
  } catch {
    return null
  }
}

/** Restore a previously captured range after the editor is focused again. */
export function restoreEditableRange(root: HTMLElement | null, range: Range | null): boolean {
  if (!root || !range) return false
  try {
    if (!root.contains(range.commonAncestorContainer)) return false
    const sel = window.getSelection()
    if (!sel) return false
    sel.removeAllRanges()
    sel.addRange(range)
    return true
  } catch {
    return false
  }
}
