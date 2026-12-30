import { newNoteHotkey } from './displayMode'
import { countNoteWords } from './wordCount'
import { formatPropertyValue, parsePropertyValue } from './propertyValues'
import { hotkeyAllowedWhileTyping, hotkeyEventMatch } from './commandStore'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

function key(partial: {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  code?: string
}): KeyboardEvent {
  return {
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...partial,
  } as KeyboardEvent
}

function testNewNoteHotkey() {
  assert(newNoteHotkey(true) === 'Mod+N', 'installed app uses Mod+N')
  assert(newNoteHotkey(false) === 'Mod+Alt+N', 'browser tab uses Mod+Alt+N')
}

function testHotkeys() {
  assert(
    hotkeyEventMatch(key({ key: 'n', metaKey: true, altKey: true }), 'Mod+Alt+N'),
    'Mod+Alt+N matches',
  )
  assert(
    !hotkeyEventMatch(key({ key: 'n', metaKey: true }), 'Mod+Alt+N'),
    'Mod+N is not Mod+Alt+N',
  )
  assert(
    hotkeyEventMatch(key({ key: '\\', metaKey: true, code: 'Backslash' }), 'Mod+\\'),
    'Mod+\\ matches',
  )
  assert(
    hotkeyEventMatch(key({ key: ';', metaKey: true }), 'Mod+;'),
    'Mod+; matches',
  )
  assert(
    hotkeyEventMatch(key({ key: 'Enter', metaKey: true }), 'Mod+Enter'),
    'Mod+Enter matches',
  )
  assert(hotkeyAllowedWhileTyping('Mod+Alt+N'), 'browser new-note allowed while typing')
  assert(hotkeyAllowedWhileTyping('Mod+;'), 'add property allowed while typing')
  assert(hotkeyAllowedWhileTyping('Mod+\\'), 'toggle sidebar allowed while typing')
  assert(hotkeyAllowedWhileTyping('Mod+Enter'), 'checkbox allowed while typing')
}

function testWordCount() {
  assert(countNoteWords('') === 0, 'empty')
  assert(countNoteWords('# Title\n\nHello world') === 3, 'heading plus two words')
  assert(countNoteWords('---\ntags: a\n---\n# Title\n\nHello') === 2, 'frontmatter excluded')
}

function testPropertyValues() {
  assert(formatPropertyValue(['a', 'b']) === 'a, b', 'list format')
  assert(formatPropertyValue(true) === 'true', 'bool format')
  assert(JSON.stringify(parsePropertyValue('a, b', ['x'])) === JSON.stringify(['a', 'b']), 'list parse')
  assert(parsePropertyValue('true', false) === true, 'bool parse')
  assert(parsePropertyValue('12', 1) === 12, 'number parse')
}

testNewNoteHotkey()
testHotkeys()
testWordCount()
testPropertyValues()
console.log('displayMode/hotkey/properties tests ok')
