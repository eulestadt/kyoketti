import { firstMarkdownH1, isHeadingOnlyChange } from './noteNames'
import { createSaveScheduler, SAVE_IDLE_MS, SAVE_MAX_MS } from './saveSchedule'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

function testHeadingOnlyChange() {
  assert(isHeadingOnlyChange('# Hello\n\n', '# Hello\n\n'), 'identical')
  assert(isHeadingOnlyChange('# Hello\n\n', '# World\n\n'), 'title only')
  assert(!isHeadingOnlyChange('# Hello\n\n', '# Hello\n\nbody'), 'body is not title-only')
  assert(!isHeadingOnlyChange('# Hello\n\nbody', '# Hello\n\nbody!'), 'body edit')
  assert(!isHeadingOnlyChange('# Hello\n\n', '# Hello\n\n\n'), 'newline after title is body')
  const fm = '---\ntags: a\n---\n# T\n\n'
  assert(isHeadingOnlyChange(fm, '---\ntags: a\n---\n# Other\n\n'), 'frontmatter title only')
  assert(!isHeadingOnlyChange(fm, '---\ntags: a\n---\n# T\n\nHi'), 'frontmatter then body')
  assert(!isHeadingOnlyChange('no heading', 'no heading\nmore'), 'no h1 is body')
}

function testHeadingTextChanged() {
  assert(firstMarkdownH1('# Hello\n\n') !== firstMarkdownH1('# World\n\n'), 'title text')
  assert(firstMarkdownH1('# Hello\n\n') === firstMarkdownH1('# Hello\n\nbody'), 'body keeps title')
  assert(firstMarkdownH1('# Hello\n\n') === firstMarkdownH1('# Hello\n\n\n'), 'blank lines keep title')
}

function testSaveScheduler() {
  type Job = { at: number; fn: () => void; id: number }
  const jobs: Job[] = []
  let now = 0
  let nextId = 1
  let flushes = 0
  const clock = {
    setTimeout(fn: () => void, ms: number) {
      const id = nextId++
      jobs.push({ at: now + ms, fn, id })
      return id
    },
    clearTimeout(id: number) {
      const i = jobs.findIndex((job) => job.id === id)
      if (i >= 0) jobs.splice(i, 1)
    },
  }
  function advance(ms: number) {
    const target = now + ms
    while (true) {
      jobs.sort((a, b) => a.at - b.at)
      const next = jobs[0]
      if (!next || next.at > target) break
      now = next.at
      jobs.shift()
      next.fn()
    }
    now = target
  }
  const scheduler = createSaveScheduler(() => {
    flushes += 1
  }, { clock })

  scheduler.schedule()
  advance(SAVE_IDLE_MS - 1)
  assert(flushes === 0, 'idle not fired early')
  scheduler.schedule()
  advance(SAVE_IDLE_MS)
  assert(flushes === 1, 'idle flush after pause')

  flushes = 0
  scheduler.schedule()
  for (let i = 0; i < 12; i++) {
    advance(400)
    scheduler.schedule()
  }
  assert(flushes === 1, 'max flush while still typing')
  assert(now >= SAVE_MAX_MS, 'max wait elapsed')

  flushes = 0
  scheduler.schedule()
  scheduler.clear()
  advance(SAVE_MAX_MS + SAVE_IDLE_MS)
  assert(flushes === 0, 'clear cancels both timers')
}

testHeadingOnlyChange()
testHeadingTextChanged()
testSaveScheduler()
console.log('saveSchedule tests ok')
