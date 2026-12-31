import { contentHasUnlinkedMention, findUnlinkedMentions } from './unlinkedMentions'
import type { NoteMeta } from '../types'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

function note(id: string, title: string, content: string, aliases?: string[]): NoteMeta {
  return {
    id,
    name: `${title}.md`,
    path: `${title}.md`,
    title,
    content,
    frontmatter: {},
    aliases,
    tags: [],
    links: [],
  }
}

assert(contentHasUnlinkedMention('See Isaac Newton today', ['isaac newton']), 'plain mention')
assert(!contentHasUnlinkedMention('See [[Isaac Newton]] today', ['isaac newton']), 'linked mention is not unlinked')
assert(contentHasUnlinkedMention('Newton and [[Other]]', ['newton']), 'mention beside a different link')
assert(!contentHasUnlinkedMention('newtons', ['newton']), 'no partial word')

const target = note('n', 'Isaac Newton', '# Isaac Newton\n')
const linked = note('a', 'Laws', 'See [[Isaac Newton]]')
const unlinked = note('b', 'Gravity', 'Isaac Newton wrote about gravity.')
const other = note('c', 'Other', 'Nothing here')
const found = findUnlinkedMentions([target, linked, unlinked, other], target, ['a'])
assert(found.length === 1 && found[0]?.id === 'b', 'only the unlinked note')

console.log('unlinkedMentions tests ok')
