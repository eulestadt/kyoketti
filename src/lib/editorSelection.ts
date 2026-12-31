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

export type EditableOffset = { start: number; end: number }

function nodeOffset(root: HTMLElement, node: Node, offset: number): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let total = 0
  let current = walker.nextNode()
  while (current) {
    if (current === node) return total + offset
    total += current.textContent?.length ?? 0
    current = walker.nextNode()
  }
  if (node === root) return Math.min(offset, total)
  return total
}

/** Character offsets of the current selection inside `root`. */
export function captureEditableOffset(root: HTMLElement | null): EditableOffset | null {
  if (!root) return null
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  const start = nodeOffset(root, range.startContainer, range.startOffset)
  const end = nodeOffset(root, range.endContainer, range.endOffset)
  return { start, end }
}

function pointAt(root: HTMLElement, target: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let remaining = Math.max(0, target)
  let current = walker.nextNode()
  let last: Node | null = null
  while (current) {
    const len = current.textContent?.length ?? 0
    if (remaining <= len) return { node: current, offset: remaining }
    remaining -= len
    last = current
    current = walker.nextNode()
  }
  if (last) return { node: last, offset: last.textContent?.length ?? 0 }
  return { node: root, offset: 0 }
}

/** Restore a caret/selection from character offsets after the DOM was rewritten. */
export function restoreEditableOffset(root: HTMLElement | null, saved: EditableOffset | null): boolean {
  if (!root || !saved) return false
  try {
    const start = pointAt(root, saved.start)
    const end = pointAt(root, saved.end)
    const range = document.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    const sel = window.getSelection()
    if (!sel) return false
    sel.removeAllRanges()
    sel.addRange(range)
    return true
  } catch {
    return false
  }
}

/** True when only the vault id changed (create/rename remap), not the open note. */
export function isEditorIdRemap(
  previousId: string | null,
  nextId: string | null,
  previousEpoch: number,
  nextEpoch: number,
  content: string,
  lastSerialized: string,
): boolean {
  return Boolean(
    previousId &&
      nextId &&
      previousId !== nextId &&
      previousEpoch === nextEpoch &&
      content === lastSerialized,
  )
}
