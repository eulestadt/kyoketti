import { bodyLineToSourceLine } from './headingJump'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

assert(bodyLineToSourceLine('# Title\n\nHi', 1) === 1, 'no frontmatter')
assert(bodyLineToSourceLine('---\na: 1\n---\n# Title\n', 1) === 4, 'frontmatter offsets heading')
assert(bodyLineToSourceLine('---\na: 1\n---\n# Title\n\n## Next\n', 3) === 6, 'later heading')

console.log('headingJump tests ok')
