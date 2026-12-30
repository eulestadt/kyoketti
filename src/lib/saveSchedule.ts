/** Idle flush after typing pauses; max wait while typing continues. Whichever is earlier. */
export const SAVE_IDLE_MS = 900
export const SAVE_MAX_MS = 4000
export const HEADING_SYNC_IDLE_MS = 2500

export type SaveClock = {
  setTimeout: (fn: () => void, ms: number) => number
  clearTimeout: (id: number) => void
}

export type SaveScheduler = {
  schedule: () => void
  clear: () => void
}

const defaultClock: SaveClock = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id),
}

/** Reset idle on every keystroke; start max only once per dirty burst. */
export function createSaveScheduler(
  flush: () => void,
  options?: { idleMs?: number; maxMs?: number; clock?: SaveClock },
): SaveScheduler {
  const idleMs = options?.idleMs ?? SAVE_IDLE_MS
  const maxMs = options?.maxMs ?? SAVE_MAX_MS
  const clock = options?.clock ?? defaultClock
  let idle: number | null = null
  let max: number | null = null

  const clear = () => {
    if (idle != null) clock.clearTimeout(idle)
    if (max != null) clock.clearTimeout(max)
    idle = null
    max = null
  }

  const fire = () => {
    clear()
    flush()
  }

  return {
    schedule() {
      if (idle != null) clock.clearTimeout(idle)
      idle = clock.setTimeout(fire, idleMs)
      if (max == null) max = clock.setTimeout(fire, maxMs)
    },
    clear,
  }
}
