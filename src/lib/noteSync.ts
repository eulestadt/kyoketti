/** Cross-window note protocol.
 *
 * Same origin (two Kairos tabs/windows):
 *   Web Locks give one writer per file. BroadcastChannel streams the live buffer
 *   to followers so they stay in sync instead of forking a second dirty copy.
 *   "Edit here" steals the lock; the previous writer becomes a live follower.
 *
 * Other devices / browsers (no shared locks):
 *   The vault is the source of truth. A focused window reloads the open note
 *   when it has no unsaved edits. If both copies are dirty, the user chooses
 *   keep-mine or load-theirs. Saving is last-write-wins.
 */

export const NOTE_SYNC_CHANNEL = 'kairos-note-sync'
export const HEARTBEAT_MS = 4000
export const CLAIM_WAIT_MS = 1200
export const EDIT_BROADCAST_MS = 60
export const RECONCILE_GRACE_MS = 2000

export function newInstanceId(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function vaultSyncKey(kind: string, folderId: string | undefined | null): string {
  return `${kind}:${folderId || 'none'}`
}

export function lockNameFor(vaultKey: string, fileId: string): string {
  return `kairos-note:${vaultKey}:${fileId}`
}

/** Lower instance id keeps the lock when two tabs race. */
export function shouldYieldToPeer(selfId: string, peerId: string): boolean {
  return selfId > peerId
}

export type NoteSyncMessage =
  | {
      v: 1
      type: 'open'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      writer: boolean
      seq: number
      dirty: boolean
      content?: string
    }
  | {
      v: 1
      type: 'close'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
    }
  | {
      v: 1
      type: 'edit'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      seq: number
      content: string
    }
  | {
      v: 1
      type: 'saved'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      seq: number
      content: string
    }
  | {
      v: 1
      type: 'claim'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
    }
  | {
      v: 1
      type: 'yield'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      seq: number
      content: string
    }
  | {
      v: 1
      type: 'request'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
    }
  | {
      v: 1
      type: 'state'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      writer: boolean
      seq: number
      dirty: boolean
      content: string
    }
  | {
      v: 1
      type: 'remap'
      vaultKey: string
      instanceId: string
      at: number
      fileId: string
      toId: string
    }
  | {
      v: 1
      type: 'bye'
      vaultKey: string
      instanceId: string
      at: number
      fileIds: string[]
    }
  | {
      v: 1
      type: 'refresh'
      vaultKey: string
      instanceId: string
      at: number
    }

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type Postable = DistributiveOmit<NoteSyncMessage, 'v' | 'vaultKey' | 'instanceId' | 'at'>

export type NotePresenceHandlers = {
  getVaultKey: () => string
  shouldLock: (fileId: string) => boolean
  getContent: (fileId: string) => string | undefined
  isDirty: (fileId: string) => boolean
  applyPeer: (fileId: string, content: string, info: { seq: number; saved: boolean }) => void
  onRoleChange: (fileId: string, role: 'write' | 'follow') => void
  saveIfDirty: (fileId: string) => Promise<void>
  onPeerRefresh?: () => void
}

export class NoteLockTable {
  private held = new Map<string, () => void>()
  private pending = new Map<string, Promise<boolean>>()

  has(key: string): boolean {
    return this.held.has(key)
  }

  async tryAcquire(key: string): Promise<boolean> {
    if (this.held.has(key)) return true
    const inflight = this.pending.get(key)
    if (inflight) return inflight
    const job = this.acquire(key)
    this.pending.set(key, job)
    try {
      return await job
    } finally {
      this.pending.delete(key)
    }
  }

  release(key: string) {
    const release = this.held.get(key)
    if (!release) return
    this.held.delete(key)
    release()
  }

  releaseAll() {
    for (const key of [...this.held.keys()]) this.release(key)
  }

  private acquire(key: string): Promise<boolean> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    if (!locks?.request) {
      this.held.set(key, () => {
        this.held.delete(key)
      })
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      let settled = false
      void locks.request(key, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          if (!settled) {
            settled = true
            resolve(false)
          }
          return
        }
        await new Promise<void>((release) => {
          this.held.set(key, () => {
            this.held.delete(key)
            release()
          })
          if (!settled) {
            settled = true
            resolve(true)
          }
        })
      })
    })
  }
}

export class NotePresence {
  readonly instanceId = newInstanceId()
  readonly writers = new Set<string>()
  readonly followers = new Set<string>()
  private readonly seq = new Map<string, number>()
  private readonly locks = new NoteLockTable()
  private channel: BroadcastChannel | null = null
  private heartbeat: number | null = null
  private handlers: NotePresenceHandlers | null = null
  private yieldWaiters = new Map<string, Array<(msg: Extract<NoteSyncMessage, { type: 'yield' }>) => void>>()
  private pageHide = () => this.shutdown()
  private onMessage = (event: MessageEvent) => {
    const msg = event.data as NoteSyncMessage | undefined
    if (!msg || msg.v !== 1 || msg.instanceId === this.instanceId) return
    if (msg.vaultKey !== this.vaultKey()) return
    void this.handle(msg)
  }

  attach(handlers: NotePresenceHandlers) {
    this.handlers = handlers
    if (typeof BroadcastChannel !== 'undefined' && !this.channel) {
      this.channel = new BroadcastChannel(NOTE_SYNC_CHANNEL)
      this.channel.addEventListener('message', this.onMessage)
    }
    if (this.heartbeat == null) {
      this.heartbeat = window.setInterval(() => void this.tick(), HEARTBEAT_MS)
    }
    window.addEventListener('pagehide', this.pageHide)
  }

  detach() {
    this.shutdown()
    this.handlers = null
  }

  following(fileId: string | null | undefined): boolean {
    return Boolean(fileId && this.followers.has(fileId))
  }

  async roleFor(fileId: string): Promise<'write' | 'follow'> {
    const handlers = this.handlers
    if (!handlers || !handlers.shouldLock(fileId)) {
      this.writers.add(fileId)
      this.followers.delete(fileId)
      handlers?.onRoleChange(fileId, 'write')
      return 'write'
    }
    if (this.writers.has(fileId) && this.locks.has(this.lockName(fileId))) {
      this.post({
        type: 'open',
        fileId,
        writer: true,
        seq: this.seq.get(fileId) ?? 0,
        dirty: handlers.isDirty(fileId),
        content: handlers.getContent(fileId),
      })
      return 'write'
    }
    const got = await this.locks.tryAcquire(this.lockName(fileId))
    if (got) {
      this.becomeWriter(fileId, false)
      return 'write'
    }
    this.becomeFollower(fileId, true)
    return 'follow'
  }

  release(fileId: string) {
    this.locks.release(this.lockName(fileId))
    this.writers.delete(fileId)
    this.followers.delete(fileId)
    this.post({ type: 'close', fileId })
  }

  releaseAll() {
    const ids = [...this.writers, ...this.followers]
    this.locks.releaseAll()
    this.writers.clear()
    this.followers.clear()
    if (ids.length) this.post({ type: 'bye', fileIds: ids })
  }

  remap(from: string, to: string) {
    if (from === to) return
    const wasWriter = this.writers.has(from)
    const wasFollow = this.followers.has(from)
    const seq = this.seq.get(from) ?? 0
    this.seq.delete(from)
    this.seq.set(to, seq)
    this.writers.delete(from)
    this.followers.delete(from)
    this.locks.release(this.lockName(from))
    this.post({ type: 'remap', fileId: from, toId: to })
    if (wasWriter) void this.roleFor(to)
    else if (wasFollow) this.becomeFollower(to, true)
  }

  broadcastEdit(fileId: string, content: string) {
    if (!this.writers.has(fileId)) return
    const seq = this.nextSeq(fileId)
    this.post({ type: 'edit', fileId, seq, content })
  }

  broadcastSaved(fileId: string, content: string) {
    if (!this.writers.has(fileId)) return
    const seq = this.seq.get(fileId) ?? this.nextSeq(fileId)
    this.post({ type: 'saved', fileId, seq, content })
  }

  broadcastRefresh() {
    this.post({ type: 'refresh' })
  }

  async claim(fileId: string): Promise<boolean> {
    if (this.writers.has(fileId)) return true
    this.post({ type: 'claim', fileId })
    const yielded = await this.waitForYield(fileId, CLAIM_WAIT_MS)
    if (yielded) {
      this.noteSeq(fileId, yielded.seq)
      this.handlers?.applyPeer(fileId, yielded.content, { seq: yielded.seq, saved: true })
    }
    const got = await this.locks.tryAcquire(this.lockName(fileId))
    if (!got) return false
    this.becomeWriter(fileId, false)
    return true
  }

  private becomeWriter(fileId: string, requestState: boolean) {
    this.followers.delete(fileId)
    this.writers.add(fileId)
    const handlers = this.handlers
    handlers?.onRoleChange(fileId, 'write')
    this.post({
      type: 'open',
      fileId,
      writer: true,
      seq: this.seq.get(fileId) ?? 0,
      dirty: handlers?.isDirty(fileId) ?? false,
      content: handlers?.getContent(fileId),
    })
    if (requestState) this.post({ type: 'request', fileId })
  }

  private becomeFollower(fileId: string, requestState: boolean) {
    this.writers.delete(fileId)
    this.followers.add(fileId)
    this.handlers?.onRoleChange(fileId, 'follow')
    this.post({
      type: 'open',
      fileId,
      writer: false,
      seq: this.seq.get(fileId) ?? 0,
      dirty: false,
    })
    if (requestState) this.post({ type: 'request', fileId })
  }

  private async yieldFile(fileId: string) {
    const handlers = this.handlers
    if (!handlers || !this.writers.has(fileId)) return
    try {
      await handlers.saveIfDirty(fileId)
    } catch {
      /* still yield so the other window can edit */
    }
    const content = handlers.getContent(fileId) ?? ''
    const seq = this.seq.get(fileId) ?? 0
    this.locks.release(this.lockName(fileId))
    this.writers.delete(fileId)
    this.followers.add(fileId)
    this.post({ type: 'yield', fileId, seq, content })
    handlers.onRoleChange(fileId, 'follow')
  }

  private async handle(msg: NoteSyncMessage) {
    const handlers = this.handlers
    if (!handlers) return
    switch (msg.type) {
      case 'edit':
        if (this.staleSeq(msg.fileId, msg.seq)) return
        handlers.applyPeer(msg.fileId, msg.content, { seq: msg.seq, saved: false })
        return
      case 'saved':
        if (this.staleSeq(msg.fileId, msg.seq)) return
        handlers.applyPeer(msg.fileId, msg.content, { seq: msg.seq, saved: true })
        return
      case 'state':
        if (this.staleSeq(msg.fileId, msg.seq)) return
        handlers.applyPeer(msg.fileId, msg.content, { seq: msg.seq, saved: !msg.dirty })
        if (msg.writer && this.writers.has(msg.fileId) && shouldYieldToPeer(this.instanceId, msg.instanceId)) {
          await this.yieldFile(msg.fileId)
        }
        return
      case 'open':
        if (msg.writer && msg.content != null && !this.staleSeq(msg.fileId, msg.seq)) {
          handlers.applyPeer(msg.fileId, msg.content, { seq: msg.seq, saved: !msg.dirty })
        }
        if (msg.writer && this.writers.has(msg.fileId) && shouldYieldToPeer(this.instanceId, msg.instanceId)) {
          await this.yieldFile(msg.fileId)
        }
        return
      case 'request':
        if (!this.writers.has(msg.fileId)) return
        this.post({
          type: 'state',
          fileId: msg.fileId,
          writer: true,
          seq: this.seq.get(msg.fileId) ?? 0,
          dirty: handlers.isDirty(msg.fileId),
          content: handlers.getContent(msg.fileId) ?? '',
        })
        return
      case 'claim':
        if (this.writers.has(msg.fileId)) await this.yieldFile(msg.fileId)
        return
      case 'refresh':
        handlers.onPeerRefresh?.()
        return
      case 'yield': {
        const waiters = this.yieldWaiters.get(msg.fileId)
        if (waiters?.length) {
          this.yieldWaiters.delete(msg.fileId)
          for (const wait of waiters) wait(msg)
        } else if (this.followers.has(msg.fileId) && !this.staleSeq(msg.fileId, msg.seq)) {
          handlers.applyPeer(msg.fileId, msg.content, { seq: msg.seq, saved: true })
        }
        return
      }
      case 'close':
      case 'bye': {
        const ids = msg.type === 'bye' ? msg.fileIds : [msg.fileId]
        for (const fileId of ids) {
          if (this.followers.has(fileId)) void this.roleFor(fileId)
        }
        return
      }
      case 'remap': {
        const from = msg.fileId
        const to = msg.toId
        if (this.writers.has(from) || this.followers.has(from)) {
          const follow = this.followers.has(from)
          this.seq.set(to, this.seq.get(from) ?? 0)
          this.seq.delete(from)
          this.writers.delete(from)
          this.followers.delete(from)
          this.locks.release(this.lockName(from))
          if (follow) this.becomeFollower(to, false)
          else void this.roleFor(to)
        }
        return
      }
      default:
        return
    }
  }

  private async tick() {
    for (const fileId of [...this.followers]) {
      if (!this.handlers?.shouldLock(fileId)) continue
      if (this.locks.has(this.lockName(fileId))) {
        this.becomeWriter(fileId, false)
        continue
      }
      const got = await this.locks.tryAcquire(this.lockName(fileId))
      if (got) this.becomeWriter(fileId, false)
    }
  }

  private waitForYield(fileId: string, ms: number) {
    return new Promise<Extract<NoteSyncMessage, { type: 'yield' }> | null>((resolve) => {
      const list = this.yieldWaiters.get(fileId) ?? []
      const timer = window.setTimeout(() => {
        const current = this.yieldWaiters.get(fileId)
        if (current) {
          this.yieldWaiters.set(
            fileId,
            current.filter((fn) => fn !== onYield),
          )
        }
        resolve(null)
      }, ms)
      const onYield = (msg: Extract<NoteSyncMessage, { type: 'yield' }>) => {
        window.clearTimeout(timer)
        resolve(msg)
      }
      list.push(onYield)
      this.yieldWaiters.set(fileId, list)
    })
  }

  private nextSeq(fileId: string): number {
    const seq = (this.seq.get(fileId) ?? 0) + 1
    this.seq.set(fileId, seq)
    return seq
  }

  private noteSeq(fileId: string, seq: number) {
    const current = this.seq.get(fileId) ?? -1
    if (seq > current) this.seq.set(fileId, seq)
  }

  /** True when this update is older than one we already applied. Same seq is allowed (edit then saved). */
  private staleSeq(fileId: string, seq: number): boolean {
    const current = this.seq.get(fileId) ?? -1
    if (seq < current) return true
    this.seq.set(fileId, seq)
    return false
  }

  private lockName(fileId: string) {
    return lockNameFor(this.vaultKey(), fileId)
  }

  private vaultKey() {
    return this.handlers?.getVaultKey() ?? vaultSyncKey('none', null)
  }

  private post(payload: Postable) {
    if (!this.channel) return
    const message = {
      ...payload,
      v: 1 as const,
      vaultKey: this.vaultKey(),
      instanceId: this.instanceId,
      at: Date.now(),
    }
    this.channel.postMessage(message)
  }

  private shutdown() {
    const ids = [...this.writers, ...this.followers]
    if (this.channel && ids.length) {
      try {
        this.channel.postMessage({
          v: 1,
          type: 'bye',
          vaultKey: this.vaultKey(),
          instanceId: this.instanceId,
          at: Date.now(),
          fileIds: ids,
        } satisfies NoteSyncMessage)
      } catch {
        /* closing */
      }
    }
    this.locks.releaseAll()
    this.writers.clear()
    this.followers.clear()
    if (this.heartbeat != null) {
      window.clearInterval(this.heartbeat)
      this.heartbeat = null
    }
    if (this.channel) {
      this.channel.removeEventListener('message', this.onMessage)
      this.channel.close()
      this.channel = null
    }
    window.removeEventListener('pagehide', this.pageHide)
  }
}
