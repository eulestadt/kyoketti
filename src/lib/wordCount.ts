import { parseFrontmatter } from './markdown'

/** Count words in the note body (frontmatter excluded). */
export function countNoteWords(raw: string): number {
  const { body } = parseFrontmatter(raw)
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/[#*_>~|[\](){}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return 0
  return text.split(' ').filter(Boolean).length
}
