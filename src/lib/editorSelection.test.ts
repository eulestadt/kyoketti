import { isEditorIdRemap } from './editorSelection'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

assert(isEditorIdRemap('temp', 'drive-1', 3, 3, '# Hi\n', '# Hi\n'), 'same body after id remap')
assert(!isEditorIdRemap('a', 'b', 3, 4, '# Hi\n', '# Hi\n'), 'opening another note is not a remap')
assert(!isEditorIdRemap('a', 'b', 3, 3, '# A\n', '# B\n'), 'different note content is not a remap')
assert(!isEditorIdRemap('a', 'a', 3, 3, '# Hi\n', '# Hi\n'), 'same id is not a remap')
assert(!isEditorIdRemap(null, 'a', 0, 1, '# Hi\n', '# Hi\n'), 'first open is not a remap')

console.log('editorSelection tests ok')
