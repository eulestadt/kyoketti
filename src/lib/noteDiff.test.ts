import {
  shortNoteDiff,
  unmatchedLines,
  wouldDropLocalEdits,
} from './noteDiff'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

function testWouldDrop() {
  assert(!wouldDropLocalEdits('a', 'a', 'a'), 'identical')
  assert(!wouldDropLocalEdits('a\r\nb', 'a\nb', 'a\nb'), 'newline normalize')
  assert(!wouldDropLocalEdits('acked', 'from elsewhere', 'acked'), 'clean may load remote')
  assert(wouldDropLocalEdits('typed more', 'old vault', 'old vault'), 'unacked vs old vault')
  assert(wouldDropLocalEdits('typed more', 'old vault', undefined), 'no ack yet')
  assert(wouldDropLocalEdits('typed', 'other device', 'old vault'), 'diverged from both')
  assert(!wouldDropLocalEdits('typed', 'typed', 'old vault'), 'already matches remote')
}

function testUnmatched() {
  const other = new Map([
    ['keep', 1],
    ['x', 2],
  ])
  assert(
    unmatchedLines(['keep', 'mine', 'x', 'x', 'extra'], other).join('|') === 'mine|extra',
    'excess lines',
  )
}

function testShortDiff() {
  const diff = shortNoteDiff('# Note\n\nhello\n', '# Note\n\nhello\nworld\n')
  assert(diff.summary.includes('−') && diff.summary.includes('+'), 'summary counts')
  assert(diff.rows.some((row) => row.kind === 'add' && row.text.includes('world')), 'vault-only line')
  const mineOnly = shortNoteDiff('# Note\n\nI typed this\n', '# Note\n\n')
  assert(mineOnly.rows.some((row) => row.kind === 'del' && row.text.includes('I typed this')), 'mine-only line')
  const order = shortNoteDiff('a\nb\n', 'b\na\n')
  assert(order.rows.length === 0, 'reorder has no unmatched lines')
  assert(order.summary.includes('order'), 'reorder summary')
}

testWouldDrop()
testUnmatched()
testShortDiff()
console.log('noteDiff tests ok')
