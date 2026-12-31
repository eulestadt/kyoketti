const DIFF_ROWS = 6
const DIFF_COLS = 72

export function normalizeNoteText(text: string): string {
  return text.replace(/\r\n/g, '\n')
}

/**
 * True when adopting `remote` would discard buffer text that the vault has
 * not acknowledged. Clean buffers (local === last ack) may load remote silently.
 */
export function wouldDropLocalEdits(
  local: string,
  remote: string,
  acked: string | null | undefined,
): boolean {
  const l = normalizeNoteText(local)
  const r = normalizeNoteText(remote)
  if (l === r) return false
  if (acked != null && l === normalizeNoteText(acked)) return false
  return true
}

function sameNote(a: string, b: string): boolean {
  return normalizeNoteText(a) === normalizeNoteText(b)
}

/** Vault body matches a write from this browser (last ack, previous ack, or in-flight/queued). */
export function isOwnVaultEcho(
  remote: string,
  acked: string | null | undefined,
  prevAcked: string | null | undefined,
  outgoing: Iterable<string> = [],
): boolean {
  const r = normalizeNoteText(remote)
  if (acked != null && r === normalizeNoteText(acked)) return true
  if (prevAcked != null && r === normalizeNoteText(prevAcked)) return true
  for (const body of outgoing) {
    if (r === normalizeNoteText(body)) return true
  }
  return false
}

/**
 * True only when the vault copy cannot be explained as our own save.
 * A stale fetch of our last write is not "changed in another place".
 */
export function isForeignVaultChange(
  local: string,
  remote: string,
  acked: string | null | undefined,
  prevAcked: string | null | undefined,
  outgoing: Iterable<string> = [],
): boolean {
  if (sameNote(local, remote)) return false
  if (isOwnVaultEcho(remote, acked, prevAcked, outgoing)) return false
  if (acked == null) return false
  return !sameNote(remote, acked)
}

/** If the live buffer was already replaced with theirs, restore the captured mine snapshot. */
export function preferredMine(
  live: string | null | undefined,
  snapshot: string,
  remote: string,
): string {
  if (live == null) return snapshot
  if (sameNote(live, remote)) return snapshot
  return live
}

export type ShortDiffRow = { kind: 'add' | 'del'; text: string }

export type ShortDiff = {
  summary: string
  rows: ShortDiffRow[]
}

function clip(text: string): string {
  const flat = text.replace(/\t/g, '  ')
  if (flat.length <= DIFF_COLS) return flat
  return `${flat.slice(0, DIFF_COLS - 1)}…`
}

function lineCounts(lines: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1)
  return counts
}

/** Lines in `lines` that are not matched in `other`, original order. */
export function unmatchedLines(lines: string[], other: Map<string, number>): string[] {
  const left = new Map(other)
  const extra: string[] = []
  for (const line of lines) {
    const n = left.get(line) ?? 0
    if (n > 0) left.set(line, n - 1)
    else extra.push(line)
  }
  return extra
}

/** Compact mine-vs-vault line diff for the conflict banner. */
export function shortNoteDiff(mine: string, theirs: string, maxRows = DIFF_ROWS): ShortDiff {
  const localLines = normalizeNoteText(mine).split('\n')
  const remoteLines = normalizeNoteText(theirs).split('\n')
  const onlyMine = unmatchedLines(localLines, lineCounts(remoteLines))
  const onlyTheirs = unmatchedLines(remoteLines, lineCounts(localLines))
  const summary =
    onlyMine.length || onlyTheirs.length
      ? `yours −${onlyMine.length} · vault +${onlyTheirs.length}`
      : 'same lines, different order'
  const rows: ShortDiffRow[] = []
  for (const text of onlyMine) {
    if (rows.length >= maxRows) break
    rows.push({ kind: 'del', text: clip(text) })
  }
  for (const text of onlyTheirs) {
    if (rows.length >= maxRows) break
    rows.push({ kind: 'add', text: clip(text) })
  }
  return { summary, rows }
}
