import type { NoteMeta } from '../types'
import { parseFrontmatter } from './markdown'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function needlesFor(note: NoteMeta): string[] {
  const names = [note.title, ...(note.aliases ?? [])]
    .map((name) => name.trim())
    .filter((name) => name.length >= 2)
  return [...new Set(names.map((name) => name.toLowerCase()))]
}

/** True when `content` mentions a name outside of a wiki link / embed. */
export function contentHasUnlinkedMention(content: string, names: string[]): boolean {
  const { body } = parseFrontmatter(content)
  const stripped = body.replace(/!?\[\[[^\]]+\]\]/g, ' ')
  const hay = stripped.toLowerCase()
  return names.some((name) => {
    const re = new RegExp(`(^|[^\\w/])${escapeRegExp(name)}([^\\w/]|$)`, 'i')
    return re.test(hay)
  })
}

/** Notes that mention this note's title or aliases without linking to it. */
export function findUnlinkedMentions(
  notes: Iterable<NoteMeta>,
  target: NoteMeta,
  linkedIds: Iterable<string>,
): NoteMeta[] {
  const linked = new Set(linkedIds)
  const names = needlesFor(target)
  if (!names.length) return []
  const out: NoteMeta[] = []
  for (const note of notes) {
    if (note.id === target.id || linked.has(note.id)) continue
    if (contentHasUnlinkedMention(note.content, names)) out.push(note)
  }
  return out.sort((a, b) => a.title.localeCompare(b.title))
}
