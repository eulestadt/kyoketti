import { parseFrontmatter } from './markdown'

export const JUMP_HEADING_EVENT = 'kairos:jump-heading'

export type HeadingJump = {
  index: number
  line: number
  text: string
}

/** Map a 1-based body line to a 1-based line in the full note (frontmatter included). */
export function bodyLineToSourceLine(content: string, bodyLine: number): number {
  const { body } = parseFrontmatter(content)
  if (body === content) return bodyLine
  const prefix = content.slice(0, Math.max(0, content.length - body.length))
  const prefixLines = prefix.length === 0 ? 0 : prefix.split('\n').length - (prefix.endsWith('\n') ? 1 : 0)
  return prefixLines + bodyLine
}

export function jumpToHeading(detail: HeadingJump) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(JUMP_HEADING_EVENT, { detail }))
}

export function subscribeHeadingJump(handler: (detail: HeadingJump) => void): () => void {
  function onJump(event: Event) {
    const detail = (event as CustomEvent<HeadingJump>).detail
    if (detail) handler(detail)
  }
  window.addEventListener(JUMP_HEADING_EVENT, onJump)
  return () => window.removeEventListener(JUMP_HEADING_EVENT, onJump)
}

export function scrollPreviewHeading(root: ParentNode | null, index: number) {
  if (!root) return
  const headings = root.querySelectorAll('h1, h2, h3, h4, h5, h6')
  const el = headings[index]
  if (el instanceof HTMLElement) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
