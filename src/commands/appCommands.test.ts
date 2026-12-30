import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'appCommands.ts'), 'utf8')

function hasId(id: string) {
  return src.includes(`id: '${id}'`) || src.includes(`id: \`${id}`)
}

for (const id of [
  'editor:set-heading-1',
  'editor:set-heading-2',
  'editor:toggle-bold',
  'editor:toggle-italics',
  'editor:toggle-strikethrough',
  'editor:toggle-bullet-list',
  'editor:toggle-numbered-list',
  'editor:toggle-blockquote',
  'editor:insert-table',
  'editor:toggle-formatting-toolbar',
  'markdown:add-metadata-property',
  'app:toggle-left-sidebar',
  'app:show-left-sidebar',
  'editor:toggle-checklist-status',
]) {
  assert(hasId(id), `missing command ${id}`)
}

assert(src.includes("hotkey: newNoteHotkey(host.installedApp)"), 'new note hotkey is display-mode aware')
assert(src.includes("hotkey: 'Mod+;'"), 'add property uses Mod+;')
assert(src.includes("hotkey: 'Mod+\\\\'"), 'toggle left sidebar uses Mod+\\')
assert(src.includes("hotkey: 'Mod+Enter'"), 'checkbox uses Mod+Enter')

console.log('appCommands tests ok')
