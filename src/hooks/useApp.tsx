import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  clearSession,
  loadSession,
} from '../lib/googleAuth'
import {
  createBinaryFile,
  createFolder,
  createMarkdownFile,
  createTextFile,
  downloadBinaryFile,
  downloadTextFile,
  listVaultTree,
  renameFile,
  trashFile,
  updateTextFile,
  moveFile,
} from '../lib/googleDrive'
import {
  clearVaultServer,
  fetchDriveToken,
  fetchGithubToken,
  fetchMe,
  logoutServer,
  saveVaultServer,
  startGithubLogin,
  startGoogleLogin,
} from '../lib/serverAuth'
import {
  githubCreateBinary,
  githubCreateFolder,
  githubCreateNote,
  githubDelete,
  githubRead,
  githubReadBlob,
  githubRename,
  githubMove,
  githubWrite,
  listGithubVaultTree,
  pathId as githubPathId,
} from '../lib/githubVault'
import {
  demoCreateBinary,
  demoCreateFolder,
  demoCreateNote,
  demoListVault,
  demoRead,
  demoReadBlob,
  demoRename,
  demoMove,
  demoTrash,
  demoWrite,
  disableDemoMode,
  enableDemoMode,
  isDemoMode,
} from '../lib/demoVault'
import {
  clearLocalVault,
  ensureLocalPathId,
  hydrateLocalMapsFromTree,
  isLocalMode,
  localCreateBinary,
  localCreateFolder,
  localCreateNote,
  localListVault,
  localRead,
  localReadBlob,
  localRename,
  localMove,
  localTrash,
  localWrite,
  pickLocalVaultFolder,
  requestLocalVaultPermission,
  restoreLocalVault,
} from '../lib/localVault'
import {
  buildPaths,
  createEmptyIndex,
  noteFromFile,
  removeNote,
  resolveNoteRef,
  rewriteLinksForRename,
  upsertNote,
  vaultTextFiles,
  type VaultIndex,
} from '../lib/vaultIndex'
import {
  ensureMarkdownFileName,
  fileNameFromHeading,
  firstMarkdownH1,
  isMarkdownNoteName,
  isUntitledNoteName,
  noteTitleFromFileName,
  replaceFirstMarkdownH1,
  seedNoteContent,
} from '../lib/noteNames'
import { createSaveScheduler, HEADING_SYNC_IDLE_MS } from '../lib/saveSchedule'
import {
  isForeignVaultChange,
  isOwnVaultEcho,
  normalizeNoteText,
  preferredMine,
  wouldDropLocalEdits,
} from '../lib/noteDiff'
import { defaultBaseContent, ensureBaseFileName, isBaseFileName } from '../lib/bases'
import { defaultCanvasContent, ensureCanvasFileName, isCanvasFileName } from '../lib/canvas'
import { childNames, findVaultNode, isInsideVaultNode, uniqueAvailableName, uniqueCopyName } from '../lib/vaultTree'
import { insertVaultChild, moveVaultNode, remapVaultId, removeVaultNode, renameVaultNode } from '../lib/vaultMutate'
import {
  attachmentFileName,
  blobToDataUrl,
  dataUrlToBlob,
  isImageFileName,
  mimeForImageName,
} from '../lib/media'
import {
  browserOffline,
  OfflineError,
  shouldQueueOffline,
} from '../lib/offline'
import {
  clearOfflineData,
  enqueueMutation,
  getQueue,
  loadSnapshot,
  newPendingId,
  peekOfflineResume,
  remapMutationIds,
  saveSnapshot,
  setQueue,
  type MutationOp,
  type OfflineResumeInfo,
} from '../lib/offlineCache'
import {
  buildSnapshot,
  identityFromSession,
  indexFromSnapshotFiles,
  mimeForVaultName,
  pathForNewChild,
  seedContentCache,
  sessionFromIdentity,
} from '../lib/offlineApply'
import { parseDailyNoteName } from '../lib/dailyNotes'
import {
  EDIT_BROADCAST_MS,
  NotePresence,
  RECONCILE_GRACE_MS,
  vaultSyncKey,
} from '../lib/noteSync'
import type {
  AuthProvider,
  AuthSession,
  CreateFileOptions,
  CreatedFile,
  DriveFile,
  LeftPanel,
  OpenTab,
  RightPanel,
  VaultConfig,
  VaultNode,
  ViewMode,
} from '../types'

const VAULT_KEY = 'kyoketti.vault'
const VIEW_MODE_KEY = 'kyoketti.viewMode'

function loadViewMode(): ViewMode {
  try {
    const raw = localStorage.getItem(VIEW_MODE_KEY)
    if (raw === 'source' || raw === 'live' || raw === 'wysiwyg' || raw === 'reading') return raw
  } catch {
    /* ignore */
  }
  return 'wysiwyg'
}

type AppState = {
  bootstrapping: boolean
  session: AuthSession | null
  demo: boolean
  local: boolean
  connecting: boolean
  vault: VaultConfig | null
  tree: VaultNode | null
  index: VaultIndex
  loadingVault: boolean
  activeFileId: string | null
  /** Bumps when the user opens a different note. Id remaps after create/rename do not bump it. */
  editorEpoch: number
  tabs: OpenTab[]
  editorContent: string
  viewMode: ViewMode
  leftPanel: LeftPanel
  rightPanel: RightPanel
  saveStatus: 'saved' | 'saving' | 'unsaved' | 'error' | 'pending'
  error: string | null
  statusMessage: string
  searchQuery: string
  localGraph: boolean
  revealRequest: { id: string; n: number } | null
  titleSelectRequest: { id: string; n: number } | null
  treeExpandRequest: { mode: 'expand' | 'collapse'; n: number } | null
  offline: boolean
  pendingCount: number
  offlineResume: OfflineResumeInfo | null
  localPermissionNeeded: boolean
  noteFollow: boolean
  noteConflict: { fileId: string; remote: string; local: string } | null
}

type AppActions = {
  connect: () => Promise<void>
  connectGithub: () => Promise<void>
  connectLocal: () => Promise<void>
  startDemo: () => void
  disconnect: () => void
  setVault: (vault: VaultConfig) => Promise<void>
  clearVault: () => void
  refreshVault: () => Promise<void>
  openFile: (fileId: string, hint?: { name?: string; path?: string; fromHistory?: boolean }) => Promise<void>
  closeTab: (fileId: string) => void
  closeOtherTabs: (fileId: string) => void
  closeAllTabs: () => void
  closeTabsToTheRight: (fileId: string) => void
  goBack: () => void
  goForward: () => void
  undoCloseTab: () => void
  setEditorContent: (content: string) => void
  saveActiveFile: () => Promise<void>
  syncFilenameFromHeading: (fileId?: string, options?: { force?: boolean }) => Promise<void>
  createNote: (parentId: string, name: string, options?: CreateFileOptions) => Promise<CreatedFile>
  createBase: (parentId: string, name: string, options?: CreateFileOptions) => Promise<CreatedFile>
  createCanvas: (parentId: string, name: string, options?: CreateFileOptions) => Promise<CreatedFile>
  createDirectory: (parentId: string, name: string) => Promise<void>
  duplicateFile: (fileId: string) => Promise<void>
  renameNode: (id: string, name: string) => Promise<void>
  moveNode: (id: string, destFolderId: string) => Promise<void>
  deleteNode: (id: string) => Promise<void>
  writeFileContent: (fileId: string, content: string) => Promise<void>
  readFileBlob: (fileId: string) => Promise<Blob>
  createAttachment: (parentId: string, name: string, data: Blob) => Promise<CreatedFile>
  setViewMode: (mode: ViewMode) => void
  setLeftPanel: (panel: LeftPanel) => void
  setRightPanel: (panel: RightPanel) => void
  setSearchQuery: (query: string) => void
  setLocalGraph: (value: boolean) => void
  revealInNavigation: (fileId: string) => void
  expandAllFolders: () => void
  collapseAllFolders: () => void
  openNoteByTitle: (title: string, fromPath?: string) => Promise<boolean>
  setError: (error: string | null) => void
  resumeOffline: () => Promise<void>
  syncPending: () => Promise<void>
  grantLocalAccess: () => Promise<void>
  takeOverNote: () => Promise<void>
  resolveNoteConflict: (choice: 'keep' | 'theirs') => void
  authProvider: AuthProvider | null
}

const AppContext = createContext<(AppState & AppActions) | null>(null)

function loadVaultConfig(): VaultConfig | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY)
    return raw ? (JSON.parse(raw) as VaultConfig) : null
  } catch {
    return null
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [bootstrapping, setBootstrapping] = useState(true)
  const [demo, setDemo] = useState(() => isDemoMode())
  const [local, setLocal] = useState(() => isLocalMode())
  const [session, setSession] = useState<AuthSession | null>(() => {
    if (isDemoMode()) {
      return {
        accessToken: 'demo',
        expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 365,
        email: 'demo@local',
        name: 'Demo User',
      }
    }
    if (isLocalMode()) {
      return {
        accessToken: 'local',
        expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 365,
        email: 'local@device',
        name: 'Local vault',
      }
    }
    return loadSession()
  })
  const [connecting, setConnecting] = useState(false)
  const [vault, setVaultState] = useState<VaultConfig | null>(() =>
    isDemoMode() || isLocalMode() ? loadVaultConfig() : null,
  )
  const [tree, setTree] = useState<VaultNode | null>(null)
  const [index, setIndex] = useState<VaultIndex>(() => createEmptyIndex())
  const [loadingVault, setLoadingVault] = useState(false)
  const [activeFileId, setActiveFileId] = useState<string | null>(null)
  const [editorEpoch, setEditorEpoch] = useState(0)
  const [tabs, setTabs] = useState<OpenTab[]>([])
  const [editorContent, setEditorContentState] = useState('')
  const [viewMode, setViewModeState] = useState<ViewMode>(loadViewMode)
  const [leftPanel, setLeftPanel] = useState<LeftPanel>('files')
  const [rightPanel, setRightPanel] = useState<RightPanel>('backlinks')
  const [saveStatus, setSaveStatus] = useState<AppState['saveStatus']>('saved')
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState('Ready')
  const [searchQuery, setSearchQuery] = useState('')
  const [localGraph, setLocalGraph] = useState(false)
  const [revealRequest, setRevealRequest] = useState<{ id: string; n: number } | null>(null)
  const [titleSelectRequest, setTitleSelectRequest] = useState<{ id: string; n: number } | null>(null)
  const [treeExpandRequest, setTreeExpandRequest] = useState<{ mode: 'expand' | 'collapse'; n: number } | null>(null)
  const [offline, setOffline] = useState(() => browserOffline())
  const [pendingCount, setPendingCount] = useState(0)
  const [offlineResume, setOfflineResume] = useState<OfflineResumeInfo | null>(null)
  const [localPermissionNeeded, setLocalPermissionNeeded] = useState(false)
  const [followIds, setFollowIds] = useState<string[]>([])
  const [noteConflict, setNoteConflict] = useState<{
    fileId: string
    remote: string
    local: string
  } | null>(null)
  const contentCache = useRef(new Map<string, string>())
  const persistTimer = useRef<number | null>(null)
  const headingSyncTimer = useRef<number | null>(null)
  const headingSyncInFlight = useRef(false)
  const headingFollowStem = useRef(new Map<string, string>())
  const saveInFlight = useRef(false)
  const saveQueued = useRef(false)
  const idAliasRef = useRef(new Map<string, string>())
  const persistChainRef = useRef(Promise.resolve())
  const saveActiveFileRef = useRef<() => Promise<void>>(async () => {})
  const saveSchedulerRef = useRef<ReturnType<typeof createSaveScheduler> | null>(null)
  if (!saveSchedulerRef.current) {
    saveSchedulerRef.current = createSaveScheduler(() => {
      void saveActiveFileRef.current()
    })
  }
  const renameNodeRef = useRef<(id: string, name: string) => Promise<void>>(async () => {})
  const editorContentRef = useRef(editorContent)
  const activeFileIdRef = useRef(activeFileId)
  const demoRef = useRef(demo)
  const localRef = useRef(local)
  const sessionRef = useRef(session)
  const indexRef = useRef(index)
  const treeRef = useRef(tree)
  const vaultRef = useRef(vault)
  const offlineRef = useRef(offline)
  const navRef = useRef<{ stack: string[]; index: number }>({ stack: [], index: -1 })
  const closedTabsRef = useRef<OpenTab[]>([])
  const tabsRef = useRef<OpenTab[]>([])
  const syncingRef = useRef(false)
  const presenceRef = useRef<NotePresence | null>(null)
  if (!presenceRef.current) presenceRef.current = new NotePresence()
  const applyingPeerRef = useRef(false)
  const editBroadcastTimer = useRef<number | null>(null)
  const indexPatchTimer = useRef<number | null>(null)
  const lastLocalSaveAt = useRef(0)
  const ackedContentRef = useRef(new Map<string, string>())
  const prevAckedRef = useRef(new Map<string, string>())
  const suppressedRemoteRef = useRef(new Map<string, string>())
  const outgoingWritesRef = useRef(new Map<string, string[]>())
  const saveStatusRef = useRef(saveStatus)
  const saveActiveIfDirtyRef = useRef<(fileId: string) => Promise<void>>(async () => {})
  const reconcileOpenNotesRef = useRef<(onlyId?: string) => Promise<void>>(async () => {})
  const refreshVaultRef = useRef<() => Promise<void>>(async () => {})

  useEffect(() => {
    editorContentRef.current = editorContent
  }, [editorContent])
  useEffect(() => {
    activeFileIdRef.current = activeFileId
  }, [activeFileId])
  useEffect(() => {
    demoRef.current = demo
  }, [demo])
  useEffect(() => {
    localRef.current = local
  }, [local])
  useEffect(() => {
    sessionRef.current = session
  }, [session])
  useEffect(() => {
    indexRef.current = index
  }, [index])
  useEffect(() => {
    treeRef.current = tree
  }, [tree])
  useEffect(() => {
    vaultRef.current = vault
  }, [vault])
  useEffect(() => {
    tabsRef.current = tabs
  }, [tabs])
  useEffect(() => {
    offlineRef.current = offline
  }, [offline])
  useEffect(() => {
    saveStatusRef.current = saveStatus
  }, [saveStatus])

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode)
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode)
    } catch {
      /* ignore */
    }
  }, [])

  // Keep open tabs' labels in sync with the vault index (filename = title).
  useEffect(() => {
    setTabs((prev) => {
      let changed = false
      const next = prev.map((tab) => {
        const note = index.notesById.get(tab.id)
        if (!note) return tab
        if (note.name === tab.name && note.path === tab.path) return tab
        changed = true
        return { ...tab, name: note.name, path: note.path }
      })
      return changed ? next : prev
    })
  }, [index])

  const currentKind = useCallback((): 'google' | 'github' | 'local' | 'demo' => {
    if (demoRef.current) return 'demo'
    if (localRef.current) return 'local'
    return sessionRef.current?.provider === 'github' ? 'github' : 'google'
  }, [])

  const markAcked = (fileId: string, content: string) => {
    const id = resolveLiveId(fileId)
    const normalized = normalizeNoteText(content)
    const prev = ackedContentRef.current.get(id)
    if (prev != null && prev !== normalized) prevAckedRef.current.set(id, prev)
    ackedContentRef.current.set(id, normalized)
    suppressedRemoteRef.current.delete(id)
  }

  const rememberOutgoing = (fileId: string, content: string) => {
    const id = resolveLiveId(fileId)
    const normalized = normalizeNoteText(content)
    const prev = outgoingWritesRef.current.get(id) ?? []
    if (prev[prev.length - 1] === normalized) return
    outgoingWritesRef.current.set(id, [...prev, normalized].slice(-8))
  }

  const outgoingFor = (fileId: string) =>
    outgoingWritesRef.current.get(resolveLiveId(fileId)) ?? []

  const fileIsDirty = useCallback((fileId: string) => {
    if (tabsRef.current.some((tab) => tab.id === fileId && tab.dirty)) return true
    const local =
      fileId === activeFileIdRef.current
        ? editorContentRef.current
        : contentCache.current.get(fileId)
    const acked = ackedContentRef.current.get(resolveLiveId(fileId))
    if (local != null && acked != null && normalizeNoteText(local) !== acked) return true
    if (fileId !== activeFileIdRef.current) return false
    return (
      saveStatusRef.current === 'unsaved' ||
      saveStatusRef.current === 'saving' ||
      saveStatusRef.current === 'pending' ||
      saveStatusRef.current === 'error'
    )
  }, [])

  const resetNotePresence = useCallback(() => {
    presenceRef.current?.releaseAll()
    setFollowIds([])
    setNoteConflict(null)
    ackedContentRef.current.clear()
    prevAckedRef.current.clear()
    suppressedRemoteRef.current.clear()
    outgoingWritesRef.current.clear()
  }, [])

  useEffect(() => {
    const presence = presenceRef.current
    if (!presence) return
    presence.attach({
      getVaultKey: () => vaultSyncKey(currentKind(), vaultRef.current?.folderId),
      shouldLock: (fileId) => {
        const name =
          indexRef.current.notesById.get(fileId)?.name ??
          tabsRef.current.find((tab) => tab.id === fileId)?.name ??
          treeFindName(treeRef.current, fileId) ??
          ''
        return name ? !isImageFileName(name) : true
      },
      getContent: (fileId) =>
        fileId === activeFileIdRef.current
          ? editorContentRef.current
          : contentCache.current.get(fileId),
      isDirty: (fileId) => fileIsDirty(fileId),
      applyPeer: (fileId, content, info) => {
        applyingPeerRef.current = true
        contentCache.current.set(fileId, content)
        if (activeFileIdRef.current === fileId) {
          editorContentRef.current = content
          setEditorContentState(content)
          if (info.saved) {
            markAcked(fileId, content)
            setSaveStatus(offlineRef.current ? 'pending' : 'saved')
            setTabs((prev) => prev.map((tab) => (tab.id === fileId ? { ...tab, dirty: false } : tab)))
            setNoteConflict((prev) => (prev?.fileId === fileId ? null : prev))
          }
        }
        if (indexPatchTimer.current) window.clearTimeout(indexPatchTimer.current)
        indexPatchTimer.current = window.setTimeout(
          () => {
            const latest = contentCache.current.get(fileId)
            const cur = indexRef.current.notesById.get(fileId)
            if (latest == null || !cur || cur.content === latest) return
            const note = noteFromFile(
              {
                id: fileId,
                name: cur.name,
                mimeType: mimeForVaultName(cur.name),
                modifiedTime: new Date().toISOString(),
              },
              cur.path,
              latest,
            )
            const nextIndex = upsertNote(indexRef.current, note)
            indexRef.current = nextIndex
            setIndex(nextIndex)
          },
          info.saved ? 0 : 180,
        )
        window.setTimeout(() => {
          applyingPeerRef.current = false
        }, 0)
      },
      onRoleChange: (fileId, role) => {
        setFollowIds((prev) => {
          const has = prev.includes(fileId)
          if (role === 'follow') return has ? prev : [...prev, fileId]
          return has ? prev.filter((id) => id !== fileId) : prev
        })
      },
      saveIfDirty: async (fileId) => {
        await saveActiveIfDirtyRef.current(fileId)
      },
      onPeerRefresh: () => {
        void refreshVaultRef.current()
      },
    })
    return () => {
      presence.detach()
      if (indexPatchTimer.current) window.clearTimeout(indexPatchTimer.current)
      if (editBroadcastTimer.current) window.clearTimeout(editBroadcastTimer.current)
    }
  }, [currentKind, fileIsDirty])

  const persistNow = useCallback(async () => {
    const liveVault = vaultRef.current
    const liveTree = treeRef.current
    if (!liveVault || !liveTree) return
    if (demoRef.current) return
    try {
      await saveSnapshot(
        buildSnapshot({
          identity: identityFromSession(currentKind(), sessionRef.current),
          vault: liveVault,
          tree: liveTree,
          index: indexRef.current,
        }),
      )
    } catch {
      /* quota / private mode */
    }
  }, [currentKind])

  const schedulePersist = useCallback(() => {
    if (persistTimer.current) window.clearTimeout(persistTimer.current)
    persistTimer.current = window.setTimeout(() => {
      void persistNow()
    }, 400)
  }, [persistNow])

  const applySnapshot = useCallback(
    (snapshot: ReturnType<typeof buildSnapshot>) => {
      setVaultState(snapshot.vault)
      vaultRef.current = snapshot.vault
      setTree(snapshot.tree)
      treeRef.current = snapshot.tree
      const nextIndex = indexFromSnapshotFiles(snapshot.files)
      setIndex(nextIndex)
      indexRef.current = nextIndex
      seedContentCache(contentCache.current, snapshot.files)
      if (snapshot.identity.kind === 'local') {
        setLocal(true)
        setDemo(false)
        hydrateLocalMapsFromTree(snapshot.tree)
      } else if (snapshot.identity.kind === 'demo') {
        setDemo(true)
        setLocal(false)
      } else {
        setDemo(false)
        setLocal(false)
      }
      const nextSession = sessionFromIdentity(snapshot.identity)
      setSession(nextSession)
      sessionRef.current = nextSession
      try {
        localStorage.setItem(VAULT_KEY, JSON.stringify(snapshot.vault))
      } catch {
        /* ignore */
      }
    },
    [],
  )

  const resolveLiveId = (fileId: string) => {
    let cur = fileId
    for (let i = 0; i < 8; i++) {
      const next = idAliasRef.current.get(cur)
      if (!next) return cur
      cur = next
    }
    return cur
  }

  const enqueuePersist = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = persistChainRef.current.then(fn, fn)
    persistChainRef.current = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }, [])

  const remapLocalId = useCallback((from: string, to: string) => {
    if (from === to) return
    idAliasRef.current.set(from, to)
    const acked = ackedContentRef.current.get(from)
    if (acked != null) {
      ackedContentRef.current.set(to, acked)
      ackedContentRef.current.delete(from)
    }
    const prevAcked = prevAckedRef.current.get(from)
    if (prevAcked != null) {
      prevAckedRef.current.set(to, prevAcked)
      prevAckedRef.current.delete(from)
    }
    const suppressed = suppressedRemoteRef.current.get(from)
    if (suppressed != null) {
      suppressedRemoteRef.current.set(to, suppressed)
      suppressedRemoteRef.current.delete(from)
    }
    const outgoing = outgoingWritesRef.current.get(from)
    if (outgoing) {
      outgoingWritesRef.current.set(to, outgoing)
      outgoingWritesRef.current.delete(from)
    }
    presenceRef.current?.remap(from, to)
    setFollowIds((prev) => {
      if (!prev.includes(from)) return prev
      return [...new Set(prev.map((id) => (id === from ? to : id)))]
    })
    setNoteConflict((prev) => (prev?.fileId === from ? { ...prev, fileId: to } : prev))
    const cache = contentCache.current.get(from)
    if (cache != null) {
      contentCache.current.set(to, cache)
      contentCache.current.delete(from)
    }
    if (treeRef.current) {
      const nextTree = remapVaultId(treeRef.current, from, to)
      treeRef.current = nextTree
      setTree(nextTree)
    }
    const existing = indexRef.current.notesById.get(from)
    if (existing) {
      const nextIndex = upsertNote(removeNote(indexRef.current, from), { ...existing, id: to })
      indexRef.current = nextIndex
      setIndex(nextIndex)
    }
    if (activeFileIdRef.current === from) {
      activeFileIdRef.current = to
      setActiveFileId(to)
    }
    setTabs((prev) => prev.map((tab) => (tab.id === from ? { ...tab, id: to } : tab)))
    setTitleSelectRequest((prev) => (prev?.id === from ? { ...prev, id: to } : prev))
  }, [])

  const ensureDriveToken = useCallback(async (): Promise<string> => {
    if (demoRef.current) return 'demo'
    if (localRef.current) return 'local'
    if (browserOffline()) {
      throw new OfflineError()
    }
    const current = sessionRef.current
    if (current?.accessToken && current.expiresAt > Date.now() + 60_000) {
      return current.accessToken
    }
    const provider = current?.provider ?? 'google'
    let accessToken: string
    let expiresIn: number
    let githubScopes = current?.githubScopes
    if (provider === 'github') {
      const tokens = await fetchGithubToken()
      accessToken = tokens.accessToken
      expiresIn = tokens.expiresIn
      githubScopes = tokens.scopes
    } else {
      const tokens = await fetchDriveToken()
      accessToken = tokens.accessToken
      expiresIn = tokens.expiresIn
    }
    const next: AuthSession = {
      accessToken,
      expiresAt: Date.now() + expiresIn * 1000,
      email: current?.email,
      name: current?.name,
      picture: current?.picture,
      provider,
      githubScopes,
    }
    setSession(next)
    sessionRef.current = next
    setOffline(false)
    return next.accessToken
  }, [])

  useEffect(() => {
    let cancelled = false
    async function bootstrap() {
      const params = new URLSearchParams(window.location.search)
      const authError = params.get('authError')
      if (authError) {
        setError(decodeURIComponent(authError))
        params.delete('authError')
        const next = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`
        window.history.replaceState({}, '', next)
      }

      const queued = await getQueue()
      const resume = await peekOfflineResume()
      if (!cancelled) {
        setPendingCount(queued.length)
        setOfflineResume(resume)
        if (browserOffline()) setOffline(true)
      }

      if (isDemoMode()) {
        setBootstrapping(false)
        return
      }

      if (isLocalMode()) {
        try {
          const restored = await restoreLocalVault()
          if (cancelled) return
          if (!restored) {
            const snapshot = await loadSnapshot()
            if (snapshot?.identity.kind === 'local') {
              applySnapshot(snapshot)
              setOffline(true)
              setLocalPermissionNeeded(true)
              setStatusMessage(`Offline — ${snapshot.vault.folderName}`)
              setBootstrapping(false)
              return
            }
            setLocal(false)
            setSession(null)
            setVaultState(null)
            setBootstrapping(false)
            return
          }
          setLocal(true)
          setDemo(false)
          disableDemoMode()
          setSession({
            accessToken: 'local',
            expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 365,
            email: 'local@device',
            name: 'Local vault',
          })
          localStorage.setItem(VAULT_KEY, JSON.stringify(restored))
          setVaultState(restored)
          setStatusMessage(`Local vault: ${restored.folderName}`)
        } catch (err) {
          if (!cancelled) {
            const snapshot = await loadSnapshot()
            if (snapshot?.identity.kind === 'local') {
              applySnapshot(snapshot)
              setOffline(true)
              setLocalPermissionNeeded(true)
              setStatusMessage(`Offline — ${snapshot.vault.folderName}`)
            } else {
              setError(err instanceof Error ? err.message : 'Failed to restore local vault')
              setLocal(false)
              setSession(null)
              setVaultState(null)
            }
          }
        } finally {
          if (!cancelled) setBootstrapping(false)
        }
        return
      }

      try {
        const me = await fetchMe()
        if (cancelled) return
        if (!me.user) {
          if (browserOffline() && resume) {
            const snapshot = await loadSnapshot()
            if (snapshot) {
              applySnapshot(snapshot)
              setOffline(true)
              setStatusMessage(`Offline — ${snapshot.vault.folderName}`)
              setBootstrapping(false)
              return
            }
          }
          clearSession()
          setSession(null)
          setVaultState(null)
          setBootstrapping(false)
          return
        }

        setDemo(false)
        setLocal(false)
        disableDemoMode()
        const provider: AuthProvider = me.user.provider === 'github' ? 'github' : 'google'
        let accessToken: string
        let expiresIn: number
        let githubScopes: string | undefined
        if (provider === 'github') {
          const tokens = await fetchGithubToken()
          accessToken = tokens.accessToken
          expiresIn = tokens.expiresIn
          githubScopes = tokens.scopes
        } else {
          const tokens = await fetchDriveToken()
          accessToken = tokens.accessToken
          expiresIn = tokens.expiresIn
        }
        if (cancelled) return
        setSession({
          accessToken,
          expiresAt: Date.now() + expiresIn * 1000,
          email: me.user.email ?? undefined,
          name: me.user.name ?? undefined,
          picture: me.user.picture ?? undefined,
          provider,
          githubScopes,
        })
        setOffline(false)
        if (me.vault) {
          localStorage.setItem(VAULT_KEY, JSON.stringify(me.vault))
          setVaultState({ folderId: me.vault.folderId, folderName: me.vault.folderName })
          setStatusMessage(`Signed in as ${me.user.email ?? me.user.name ?? 'user'}`)
        } else {
          localStorage.removeItem(VAULT_KEY)
          setVaultState(null)
          setStatusMessage(`Signed in as ${me.user.email ?? me.user.name ?? 'user'}`)
        }
      } catch (err) {
        if (cancelled) return
        const snapshot = await loadSnapshot()
        if (snapshot && (shouldQueueOffline(err) || browserOffline())) {
          applySnapshot(snapshot)
          setOffline(true)
          setStatusMessage(`Offline — ${snapshot.vault.folderName}`)
        } else if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to restore session')
        }
      } finally {
        if (!cancelled) setBootstrapping(false)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [applySnapshot])

  const connect = useCallback(async () => {
    setConnecting(true)
    setError(null)
    disableDemoMode()
    await clearLocalVault()
    setDemo(false)
    setLocal(false)
    startGoogleLogin(false)
  }, [])

  const connectGithub = useCallback(async () => {
    setConnecting(true)
    setError(null)
    disableDemoMode()
    await clearLocalVault()
    setDemo(false)
    setLocal(false)
    startGithubLogin()
  }, [])

  const connectLocal = useCallback(async () => {
    setConnecting(true)
    setError(null)
    try {
      disableDemoMode()
      setDemo(false)
      const next = await pickLocalVaultFolder()
      setLocal(true)
      setSession({
        accessToken: 'local',
        expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 365,
        email: 'local@device',
        name: 'Local vault',
      })
      localStorage.setItem(VAULT_KEY, JSON.stringify(next))
      setVaultState(next)
      contentCache.current.clear()
      resetNotePresence()
      setTabs([])
      setActiveFileId(null)
      setEditorContentState('')
      setStatusMessage(`Local vault: ${next.folderName}`)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        /* user cancelled picker */
      } else {
        setError(err instanceof Error ? err.message : 'Failed to open local folder')
      }
    } finally {
      setConnecting(false)
    }
  }, [resetNotePresence])

  const startDemo = useCallback(() => {
    void clearLocalVault()
    enableDemoMode()
    setDemo(true)
    setLocal(false)
    setSession({
      accessToken: 'demo',
      expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 365,
      email: 'demo@local',
      name: 'Demo User',
    })
    const vaultConfig = { folderId: 'demo-root', folderName: 'Demo Vault' }
    localStorage.setItem(VAULT_KEY, JSON.stringify(vaultConfig))
    setVaultState(vaultConfig)
    setStatusMessage('Demo vault ready')
  }, [])

  const disconnect = useCallback(() => {
    void (async () => {
      if (!demo && !local) {
        try {
          await logoutServer()
        } catch {
          /* ignore */
        }
      }
      disableDemoMode()
      await clearLocalVault()
      await clearOfflineData()
      clearSession()
      localStorage.removeItem(VAULT_KEY)
      setDemo(false)
      setLocal(false)
      setSession(null)
      setVaultState(null)
      setTree(null)
      setIndex(createEmptyIndex())
      setTabs([])
      setActiveFileId(null)
      setEditorContentState('')
      resetNotePresence()
      setOfflineResume(null)
      setPendingCount(0)
      setLocalPermissionNeeded(false)
      setStatusMessage('Signed out')
    })()
  }, [demo, local, resetNotePresence])

  const refreshVault = useCallback(async () => {
    if (!vault) return
    if (!demo && !local && !session) return
    setLoadingVault(true)
    setError(null)
    setStatusMessage('Indexing vault…')
    try {
      if (!demo && browserOffline()) {
        const snapshot = await loadSnapshot()
        if (snapshot) {
          applySnapshot(snapshot)
          setOffline(true)
          setStatusMessage('Offline — showing last synced vault')
          return
        }
      }
      const accessToken = demo || local ? (demo ? 'demo' : 'local') : await ensureDriveToken()
      const github = !demo && !local && session?.provider === 'github'
      const { root, files } = demo
        ? demoListVault()
        : local
          ? await localListVault(vault.folderName)
          : github
            ? await listGithubVaultTree(accessToken, vault.folderId, vault.folderName)
            : await listVaultTree(accessToken, vault.folderId, vault.folderName)
      setTree(root)
      treeRef.current = root
      const paths = buildPaths(files, vault.folderId)
      const textFiles = vaultTextFiles(files)
      let nextIndex = createEmptyIndex()
      const batchSize = 8
      for (let i = 0; i < textFiles.length; i += batchSize) {
        const batch = textFiles.slice(i, i + batchSize)
        const contents = await Promise.all(
          batch.map(async (file) => {
            if (contentCache.current.has(file.id)) {
              return { file, content: contentCache.current.get(file.id)! }
            }
            const content = demo
              ? demoRead(file.id)
              : local
                ? await localRead(file.id)
                : github
                  ? await githubRead(accessToken, vault.folderId, file.id)
                  : await downloadTextFile(accessToken, file.id)
            contentCache.current.set(file.id, content)
            return { file, content }
          }),
        )
        for (const { file, content } of contents) {
          nextIndex = upsertNote(nextIndex, noteFromFile(file, paths.get(file.id) ?? file.name, content))
        }
      }
      setIndex(nextIndex)
      indexRef.current = nextIndex
      if (local) setLocalPermissionNeeded(false)
      const noteCount = textFiles.filter(
        (f) => !/\.base$/i.test(f.name) && !/\.canvas$/i.test(f.name),
      ).length
      const baseCount = textFiles.filter((f) => /\.base$/i.test(f.name)).length
      const canvasCount = textFiles.filter((f) => /\.canvas$/i.test(f.name)).length
      const parts = [`${noteCount} notes`]
      if (baseCount) parts.push(`${baseCount} bases`)
      if (canvasCount) parts.push(`${canvasCount} canvases`)
      setStatusMessage(`${parts.join(' · ')} indexed`)
      setOffline(false)
      await persistNow()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load vault'
      const permissionNeeded =
        local && /permission/i.test(message)
      if (permissionNeeded) setLocalPermissionNeeded(true)
      if (shouldQueueOffline(err) || permissionNeeded) {
        const snapshot = await loadSnapshot()
        if (snapshot) {
          applySnapshot(snapshot)
          setOffline(true)
          setError(null)
          setStatusMessage(
            permissionNeeded
              ? 'Folder access needed — showing last snapshot'
              : 'Offline — showing last synced vault',
          )
          return
        }
        if (treeRef.current) {
          setOffline(true)
          setError(null)
          setStatusMessage('Offline — using cached vault')
          return
        }
      }
      setError(message)
      setStatusMessage('Vault load failed')
    } finally {
      setLoadingVault(false)
    }
  }, [session, vault, demo, local, ensureDriveToken, persistNow, applySnapshot])

  refreshVaultRef.current = () => refreshVault()

  const setVault = useCallback(async (next: VaultConfig) => {
    localStorage.setItem(VAULT_KEY, JSON.stringify(next))
    setVaultState(next)
    resetNotePresence()
    setTabs([])
    setActiveFileId(null)
    setEditorContentState('')
    contentCache.current.clear()
    if (!demoRef.current && !localRef.current) {
      try {
        await saveVaultServer(next.folderId, next.folderName)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save vault preference')
      }
    }
  }, [resetNotePresence])

  const clearVault = useCallback(() => {
    void (async () => {
      if (localRef.current) {
        await clearLocalVault()
        localStorage.removeItem(VAULT_KEY)
        setLocal(false)
        setSession(null)
        setVaultState(null)
        setTree(null)
        setIndex(createEmptyIndex())
        setTabs([])
        setActiveFileId(null)
        setEditorContentState('')
        resetNotePresence()
        contentCache.current.clear()
        await clearOfflineData()
        setOfflineResume(null)
        setPendingCount(0)
        setLocalPermissionNeeded(false)
        setStatusMessage('Choose a local folder again')
        return
      }
      localStorage.removeItem(VAULT_KEY)
      setVaultState(null)
      setTree(null)
      setIndex(createEmptyIndex())
      setTabs([])
      setActiveFileId(null)
      setEditorContentState('')
      resetNotePresence()
      contentCache.current.clear()
      if (!demoRef.current) {
        void clearVaultServer().catch(() => undefined)
        void clearOfflineData()
        setOfflineResume(null)
        setPendingCount(0)
      }
    })()
  }, [resetNotePresence])

  useEffect(() => {
    if (bootstrapping) return
    if ((session || demo || local) && vault) void refreshVault()
  }, [session, vault, demo, local, refreshVault, bootstrapping])

  const openFile = useCallback(
    async (fileId: string, hint?: { name?: string; path?: string; fromHistory?: boolean }) => {
      if (!demo && !local && !session) return
      setError(null)
      try {
        const currentId = activeFileIdRef.current
        if (currentId && currentId !== fileId) {
          contentCache.current.set(currentId, editorContentRef.current)
          await saveActiveIfDirtyRef.current(currentId)
        }
        saveSchedulerRef.current?.clear()
        if (headingSyncTimer.current) {
          window.clearTimeout(headingSyncTimer.current)
          headingSyncTimer.current = null
        }
        const fromCache = contentCache.current.has(fileId)
        let content = contentCache.current.get(fileId)
        const liveIndex = indexRef.current
        const liveTree = treeRef.current
        let note = liveIndex.notesById.get(fileId)
        const fileName =
          hint?.name ?? note?.name ?? treeFindName(liveTree, fileId) ?? ''
        if (content == null && isImageFileName(fileName)) {
          content = ''
        }
        if (content == null) {
          const accessToken = demo || local ? (demo ? 'demo' : 'local') : await ensureDriveToken()
          const github = !demo && !local && session?.provider === 'github'
          content = demo
            ? demoRead(fileId)
            : local
              ? await localRead(fileId)
              : github
                ? await githubRead(accessToken, vault?.folderId ?? '', fileId)
                : await downloadTextFile(accessToken, fileId)
          contentCache.current.set(fileId, content)
        }
        if (!fromCache && content != null && !isImageFileName(fileName)) {
          markAcked(fileId, content)
        }
        if (!note) {
          const fallbackName =
            hint?.name ?? treeFindName(liveTree, fileId) ?? 'Untitled.md'
          const fallbackPath =
            hint?.path ?? treeFindPath(liveTree, fileId) ?? fallbackName
          note = {
            id: fileId,
            name: fallbackName,
            path: fallbackPath,
            title: noteTitleFromFileName(fallbackName),
            content,
            frontmatter: {},
            tags: [],
            links: [],
          }
        } else if (hint?.name && hint.name !== note.name) {
          note = {
            ...note,
            name: hint.name,
            path: hint.path ?? note.path,
            title: noteTitleFromFileName(hint.name),
          }
        }
        if (activeFileIdRef.current !== fileId) setEditorEpoch((n) => n + 1)
        setActiveFileId(fileId)
        editorContentRef.current = content
        setEditorContentState(content)
        setSaveStatus('saved')
        setTabs((prev) => {
          const existing = prev.find((t) => t.id === fileId)
          if (existing) {
            if (existing.name === note!.name && existing.path === note!.path) return prev
            return prev.map((t) =>
              t.id === fileId ? { ...t, name: note!.name, path: note!.path } : t,
            )
          }
          return [...prev, { id: fileId, path: note!.path, name: note!.name, dirty: false }]
        })
        setStatusMessage(note.path)
        if (!hint?.fromHistory) {
          const nav = navRef.current
          const next = nav.stack.slice(0, nav.index + 1)
          if (next[next.length - 1] !== fileId) next.push(fileId)
          navRef.current = { stack: next.slice(-80), index: next.length - 1 }
        }
        void presenceRef.current?.roleFor(fileId).then((role) => {
          if (activeFileIdRef.current !== fileId) return
          if (role === 'follow') {
            setSaveStatus('saved')
            setStatusMessage(`${note.path} · open in another window`)
            return
          }
          void reconcileOpenNotesRef.current(fileId)
        })
      } catch (err) {
        if (shouldQueueOffline(err)) {
          setError('This file is not available offline')
        } else {
          setError(err instanceof Error ? err.message : 'Failed to open file')
        }
      }
    },
    [session, demo, local, vault, ensureDriveToken],
  )

  const goBack = useCallback(() => {
    const nav = navRef.current
    if (nav.index <= 0) return
    nav.index -= 1
    const id = nav.stack[nav.index]
    if (id) void openFile(id, { fromHistory: true })
  }, [openFile])

  const goForward = useCallback(() => {
    const nav = navRef.current
    if (nav.index >= nav.stack.length - 1) return
    nav.index += 1
    const id = nav.stack[nav.index]
    if (id) void openFile(id, { fromHistory: true })
  }, [openFile])

  const closeTab = useCallback(
    (fileId: string) => {
      const snapshot =
        fileId === activeFileIdRef.current
          ? editorContentRef.current
          : contentCache.current.get(fileId)
      if (snapshot != null && fileIsDirty(fileId)) {
        void saveActiveIfDirtyRef.current(fileId)
      }
      const tab = tabsRef.current.find((t) => t.id === fileId)
      if (tab) closedTabsRef.current = [...closedTabsRef.current, { ...tab, dirty: false }].slice(-40)
      presenceRef.current?.release(fileId)
      setFollowIds((prev) => (prev.includes(fileId) ? prev.filter((id) => id !== fileId) : prev))
      setNoteConflict((prev) => (prev?.fileId === fileId ? null : prev))
      setTabs((prev) => {
        const next = prev.filter((t) => t.id !== fileId)
        if (activeFileIdRef.current === fileId) {
          const fallback = next[next.length - 1]
          if (fallback) void openFile(fallback.id)
          else {
            setActiveFileId(null)
            setEditorContentState('')
          }
        }
        return next
      })
    },
    [fileIsDirty, openFile],
  )

  const undoCloseTab = useCallback(() => {
    const tab = closedTabsRef.current.pop()
    if (!tab) return
    void openFile(tab.id, { name: tab.name, path: tab.path })
  }, [openFile])

  const closeOtherTabs = useCallback(
    (fileId: string) => {
      setTabs((prev) => {
        const dropped = prev.filter((t) => t.id !== fileId)
        if (dropped.length) {
          closedTabsRef.current = [...closedTabsRef.current, ...dropped.map((t) => ({ ...t, dirty: false }))].slice(-40)
          for (const tab of dropped) presenceRef.current?.release(tab.id)
          const droppedIds = new Set(dropped.map((tab) => tab.id))
          setFollowIds((ids) => ids.filter((id) => !droppedIds.has(id)))
        }
        const keep = prev.filter((t) => t.id === fileId)
        if (!keep.length) return prev
        if (activeFileIdRef.current !== fileId) void openFile(fileId)
        return keep
      })
    },
    [openFile],
  )

  const closeAllTabs = useCallback(() => {
    for (const tab of tabsRef.current) {
      if (fileIsDirty(tab.id)) void saveActiveIfDirtyRef.current(tab.id)
    }
    closedTabsRef.current = [...closedTabsRef.current, ...tabsRef.current.map((t) => ({ ...t, dirty: false }))].slice(-40)
    resetNotePresence()
    setTabs([])
    setActiveFileId(null)
    setEditorContentState('')
  }, [fileIsDirty, resetNotePresence])

  const closeTabsToTheRight = useCallback(
    (fileId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === fileId)
        if (idx < 0) return prev
        const dropped = prev.slice(idx + 1)
        if (dropped.length) {
          closedTabsRef.current = [...closedTabsRef.current, ...dropped.map((t) => ({ ...t, dirty: false }))].slice(-40)
          for (const tab of dropped) presenceRef.current?.release(tab.id)
          const droppedIds = new Set(dropped.map((tab) => tab.id))
          setFollowIds((ids) => ids.filter((id) => !droppedIds.has(id)))
        }
        const next = prev.slice(0, idx + 1)
        if (activeFileIdRef.current && !next.some((t) => t.id === activeFileIdRef.current)) {
          void openFile(fileId)
        }
        return next
      })
    },
    [openFile],
  )

  const revealInNavigation = useCallback((fileId: string) => {
    setLeftPanel('files')
    setRevealRequest((prev) => ({ id: fileId, n: (prev?.n ?? 0) + 1 }))
  }, [])

  const expandAllFolders = useCallback(() => {
    setTreeExpandRequest((prev) => ({ mode: 'expand', n: (prev?.n ?? 0) + 1 }))
  }, [])

  const collapseAllFolders = useCallback(() => {
    setTreeExpandRequest((prev) => ({ mode: 'collapse', n: (prev?.n ?? 0) + 1 }))
  }, [])

  const queueOp = useCallback(async (op: MutationOp) => {
    const next = await enqueueMutation(op)
    setPendingCount(next.length)
    setOffline(true)
    schedulePersist()
    return next.length
  }, [schedulePersist])

  const applyLocalTextFile = useCallback(
    (id: string, parentId: string, fileName: string, content: string): CreatedFile => {
      const vaultId = vaultRef.current?.folderId ?? parentId
      const path = pathForNewChild(treeRef.current, vaultId, parentId, fileName)
      const mimeType = mimeForVaultName(fileName)
      if (treeRef.current) {
        const node: VaultNode = {
          id,
          name: fileName,
          path,
          mimeType,
          isFolder: false,
          parentId,
        }
        const nextTree = insertVaultChild(treeRef.current, parentId, node)
        treeRef.current = nextTree
        setTree(nextTree)
      }
      contentCache.current.set(id, content)
      const note = noteFromFile(
        { id, name: fileName, mimeType, modifiedTime: new Date().toISOString() },
        path,
        content,
      )
      const nextIndex = upsertNote(indexRef.current, note)
      indexRef.current = nextIndex
      setIndex(nextIndex)
      if (localRef.current) ensureLocalPathId(path)
      return { id, name: fileName, path }
    },
    [],
  )

  const rememberSaved = useCallback((fileId: string, content: string, acked = true) => {
    contentCache.current.set(fileId, content)
    const existing = indexRef.current.notesById.get(fileId)
    const name = existing?.name ?? 'Untitled.md'
    const note = noteFromFile(
      {
        id: fileId,
        name,
        mimeType: mimeForVaultName(name),
        modifiedTime: new Date().toISOString(),
      },
      existing?.path ?? name,
      content,
    )
    const nextIndex = upsertNote(indexRef.current, note)
    indexRef.current = nextIndex
    setIndex(nextIndex)
    if (acked) markAcked(fileId, content)
    const live = fileId === activeFileIdRef.current ? editorContentRef.current : content
    const dirty = !acked || live !== content
    setTabs((prev) =>
      prev.map((t) =>
        t.id === fileId ? { ...t, dirty, name: note.name, path: note.path } : t,
      ),
    )
    return note
  }, [])

  const syncFilenameFromHeading = useCallback(
    async (fileId?: string, options?: { force?: boolean }) => {
      if (headingSyncInFlight.current) return
      const id = fileId ?? activeFileIdRef.current
      if (!id) return
      if (presenceRef.current?.following(id)) return
      const content = id === activeFileIdRef.current ? editorContentRef.current : contentCache.current.get(id)
      if (content == null) return
      const node = findVaultNode(treeRef.current, id)
      const name = node?.name ?? indexRef.current.notesById.get(id)?.name
      if (!name || !isMarkdownNoteName(name) || parseDailyNoteName(name)) return
      const heading = firstMarkdownH1(content)
      if (!heading) return
      const desired = fileNameFromHeading(heading, name)
      if (!desired) return
      const stem = noteTitleFromFileName(name)
      const wantStem = noteTitleFromFileName(desired)
      if (stem.toLowerCase() === wantStem.toLowerCase()) {
        if (options?.force || isUntitledNoteName(name) || headingFollowStem.current.has(id)) {
          headingFollowStem.current.set(id, stem)
        }
        return
      }
      const followed = headingFollowStem.current.get(id)
      const shouldFollow =
        options?.force ||
        isUntitledNoteName(name) ||
        (followed != null && followed.toLowerCase() === stem.toLowerCase())
      if (!shouldFollow) return
      const parentId = node?.parentId ?? vaultRef.current?.folderId
      const parent = parentId ? findVaultNode(treeRef.current, parentId) : treeRef.current
      const unique = uniqueAvailableName(
        desired,
        childNames(parent).filter((sibling) => sibling.toLowerCase() !== name.toLowerCase()),
      )
      if (unique.toLowerCase() === name.toLowerCase()) {
        headingFollowStem.current.set(id, stem)
        return
      }
      headingSyncInFlight.current = true
      headingFollowStem.current.set(id, noteTitleFromFileName(unique))
      try {
        await enqueuePersist(async () => {
          await renameNodeRef.current(id, unique)
        })
        const liveId = activeFileIdRef.current
        if (liveId && liveId !== id) {
          headingFollowStem.current.delete(id)
          headingFollowStem.current.set(liveId, noteTitleFromFileName(unique))
        }
      } finally {
        headingSyncInFlight.current = false
      }
    },
    [enqueuePersist],
  )

  const writeVaultText = useCallback(
    async (fileId: string, content: string) => {
      if (presenceRef.current?.following(fileId)) return null
      if (!demoRef.current && !localRef.current && !sessionRef.current) return null
      const note = await enqueuePersist(async () => {
        const id = resolveLiveId(fileId)
        rememberOutgoing(id, content)
        if (demoRef.current) demoWrite(id, content)
        else if (localRef.current) await localWrite(id, content)
        else {
          const accessToken = await ensureDriveToken()
          if (sessionRef.current?.provider === 'github') {
            const repoId = vaultRef.current?.folderId
            if (!repoId) throw new Error('No GitHub vault selected')
            await githubWrite(accessToken, repoId, id, content)
          } else {
            await updateTextFile(accessToken, id, content)
          }
        }
        const liveId = resolveLiveId(fileId)
        const saved = rememberSaved(liveId, content, true)
        lastLocalSaveAt.current = Date.now()
        presenceRef.current?.broadcastSaved(liveId, content)
        return saved
      })
      schedulePersist()
      return note
    },
    [enqueuePersist, ensureDriveToken, rememberSaved, schedulePersist],
  )

  const saveActiveFile = useCallback(async () => {
    const fileId = activeFileIdRef.current
    const content = editorContentRef.current
    if (!fileId) return
    if (presenceRef.current?.following(fileId)) return
    if (!demoRef.current && !localRef.current && !sessionRef.current) return
    saveSchedulerRef.current?.clear()
    if (saveInFlight.current) {
      saveQueued.current = true
      return
    }
    saveInFlight.current = true
    saveQueued.current = false
    setSaveStatus('saving')
    try {
      const note = await writeVaultText(fileId, content)
      const liveId = resolveLiveId(fileId)
      const stillActive = liveId === activeFileIdRef.current
      const leftover = stillActive && editorContentRef.current !== content
      if (stillActive && leftover) setSaveStatus('unsaved')
      else if (stillActive) {
        setSaveStatus(offlineRef.current ? 'pending' : 'saved')
        if (note) setStatusMessage(`Saved ${note.path}`)
      }
    } catch (err) {
      if (shouldQueueOffline(err)) {
        const liveId = resolveLiveId(fileId)
        const note = rememberSaved(liveId, content, false)
        presenceRef.current?.broadcastSaved(liveId, content)
        rememberOutgoing(liveId, content)
        await queueOp({ type: 'write', fileId: liveId, content })
        if (liveId === activeFileIdRef.current) {
          if (editorContentRef.current !== content) setSaveStatus('unsaved')
          else {
            setSaveStatus('pending')
            setError(null)
            setStatusMessage(`Saved on this device — ${note.path}`)
          }
        }
      } else if (resolveLiveId(fileId) === activeFileIdRef.current) {
        setSaveStatus('error')
        setError(err instanceof Error ? err.message : 'Save failed')
      }
    } finally {
      saveInFlight.current = false
      const liveId = resolveLiveId(fileId)
      const leftover =
        liveId === activeFileIdRef.current && editorContentRef.current !== content
      if (saveQueued.current) {
        saveQueued.current = false
        void saveActiveFile()
      } else if (leftover) {
        saveSchedulerRef.current?.schedule()
      }
    }
  }, [writeVaultText, queueOp, rememberSaved])

  const setEditorContent = useCallback(
    (content: string) => {
      if (applyingPeerRef.current) return
      const fileId = activeFileIdRef.current
      if (fileId && presenceRef.current?.following(fileId)) return
      const previous = editorContentRef.current
      editorContentRef.current = content
      setEditorContentState(content)
      setSaveStatus('unsaved')
      setTabs((prev) =>
        prev.map((t) => (t.id === activeFileIdRef.current ? { ...t, dirty: true } : t)),
      )
      const headingChanged = firstMarkdownH1(previous) !== firstMarkdownH1(content)
      if (headingChanged) {
        if (headingSyncTimer.current) window.clearTimeout(headingSyncTimer.current)
        headingSyncTimer.current = window.setTimeout(() => {
          if (fileId) void syncFilenameFromHeading(fileId)
        }, HEADING_SYNC_IDLE_MS)
        saveSchedulerRef.current?.schedule()
      } else {
        const leavingTitle = headingSyncTimer.current != null
        if (headingSyncTimer.current) {
          window.clearTimeout(headingSyncTimer.current)
          headingSyncTimer.current = null
        }
        if (fileId && leavingTitle) {
          void (async () => {
            await syncFilenameFromHeading(fileId)
            await saveActiveFile()
          })()
        } else {
          if (fileId) void syncFilenameFromHeading(fileId)
          saveSchedulerRef.current?.schedule()
        }
      }
      if (editBroadcastTimer.current) window.clearTimeout(editBroadcastTimer.current)
      if (fileId) {
        editBroadcastTimer.current = window.setTimeout(() => {
          presenceRef.current?.broadcastEdit(fileId, editorContentRef.current)
        }, EDIT_BROADCAST_MS)
      }
    },
    [saveActiveFile, syncFilenameFromHeading],
  )

  saveActiveFileRef.current = saveActiveFile
  saveActiveIfDirtyRef.current = async (fileId: string) => {
    if (fileId === activeFileIdRef.current) {
      if (!fileIsDirty(fileId)) return
      await saveActiveFile()
      return
    }
    if (!fileIsDirty(fileId)) return
    const content = contentCache.current.get(fileId)
    if (content == null) return
    try {
      await writeVaultText(fileId, content)
    } catch {
      /* keep dirty; next edit or focus retries */
    }
  }

  const createVaultTextFile = useCallback(
    async (
      parentId: string,
      fileName: string,
      content: string,
      kind: 'note' | 'base' | 'canvas',
      options?: CreateFileOptions,
    ): Promise<CreatedFile> => {
      const parent = findVaultNode(treeRef.current, parentId) ?? treeRef.current
      const uniqueName = uniqueAvailableName(fileName, childNames(parent))
      const vaultId = vaultRef.current?.folderId ?? parentId
      const path = pathForNewChild(treeRef.current, vaultId, parentId, uniqueName)
      const github = !demoRef.current && !localRef.current && sessionRef.current?.provider === 'github'
      const mimeType =
        kind === 'base'
          ? 'application/x-obsidian-base'
          : kind === 'canvas'
            ? 'application/x-obsidian-canvas'
            : 'text/markdown'
      const id = demoRef.current
        ? `demo-${crypto.randomUUID()}`
        : localRef.current
          ? ensureLocalPathId(path)
          : github
            ? githubPathId(vaultId, path)
            : newPendingId()

      const created = applyLocalTextFile(id, parentId, uniqueName, content)
      if (isMarkdownNoteName(uniqueName)) {
        headingFollowStem.current.set(id, noteTitleFromFileName(uniqueName))
      }

      if (options?.open !== false) {
        await openFile(created.id, { name: created.name, path: created.path })
        if (options?.selectTitle !== false && kind === 'note' && isUntitledNoteName(uniqueName)) {
          setTitleSelectRequest((prev) => ({ id: created.id, n: (prev?.n ?? 0) + 1 }))
        }
      }

      const latestContent = (fileId: string) =>
        (activeFileIdRef.current === fileId ? editorContentRef.current : null) ??
        contentCache.current.get(fileId) ??
        content

      void (async () => {
        let liveId = id
        try {
          if (demoRef.current) {
            demoCreateNote(parentId, uniqueName, latestContent(liveId), liveId)
            markAcked(liveId, latestContent(liveId))
            schedulePersist()
            return
          }
          if (localRef.current) {
            const file = await localCreateNote(parentId, uniqueName, latestContent(liveId))
            if (file.id !== liveId) {
              remapLocalId(liveId, file.id)
              liveId = file.id
            }
            const after = latestContent(liveId)
            if (after !== content) await localWrite(liveId, after)
            markAcked(liveId, latestContent(liveId))
            schedulePersist()
            return
          }
          const accessToken = await ensureDriveToken()
          const body = latestContent(liveId)
          const file = github
            ? await githubCreateNote(accessToken, vaultRef.current!.folderId, parentId, uniqueName, body)
            : kind === 'note'
              ? await createMarkdownFile(accessToken, parentId, uniqueName, body)
              : await createTextFile(accessToken, parentId, uniqueName, body, mimeType)
          if (file.id !== liveId) {
            remapLocalId(liveId, file.id)
            liveId = file.id
          }
          const after = latestContent(liveId)
          if (after !== body) {
            if (github) await githubWrite(accessToken, vaultRef.current!.folderId, liveId, after)
            else await updateTextFile(accessToken, liveId, after)
          }
          markAcked(liveId, latestContent(liveId))
          schedulePersist()
        } catch (err) {
          if (!shouldQueueOffline(err)) {
            setError(err instanceof Error ? err.message : 'Failed to create file')
          }
          await queueOp({
            type: 'create',
            tempId: liveId,
            parentId,
            name: uniqueName,
            content: latestContent(liveId),
            kind,
          })
        }
      })()

      return created
    },
    [applyLocalTextFile, ensureDriveToken, openFile, queueOp, remapLocalId, schedulePersist],
  )

  const createNote = useCallback(
    async (parentId: string, name: string, options?: CreateFileOptions): Promise<CreatedFile> => {
      const parent = findVaultNode(treeRef.current, parentId) ?? treeRef.current
      const fileName = uniqueAvailableName(ensureMarkdownFileName(name), childNames(parent))
      const content = options?.content ?? seedNoteContent(fileName)
      return createVaultTextFile(parentId, fileName, content, 'note', options)
    },
    [createVaultTextFile],
  )

  const createBase = useCallback(
    async (parentId: string, name: string, options?: CreateFileOptions): Promise<CreatedFile> => {
      const fileName = ensureBaseFileName(name)
      const content = options?.content ?? defaultBaseContent()
      return createVaultTextFile(parentId, fileName, content, 'base', options)
    },
    [createVaultTextFile],
  )

  const createCanvas = useCallback(
    async (parentId: string, name: string, options?: CreateFileOptions): Promise<CreatedFile> => {
      const fileName = ensureCanvasFileName(name)
      const content = options?.content ?? defaultCanvasContent()
      return createVaultTextFile(parentId, fileName, content, 'canvas', options)
    },
    [createVaultTextFile],
  )

  const writeFileContent = useCallback(
    async (fileId: string, content: string) => {
      if (!demoRef.current && !localRef.current && !sessionRef.current) return
      if (presenceRef.current?.following(fileId)) {
        setError('This note is open in another window')
        return
      }
      contentCache.current.set(fileId, content)
      try {
        if (demoRef.current) demoWrite(fileId, content)
        else if (localRef.current) await localWrite(fileId, content)
        else {
          const accessToken = await ensureDriveToken()
          if (sessionRef.current?.provider === 'github') {
            const repoId = vaultRef.current?.folderId
            if (!repoId) throw new Error('No GitHub vault selected')
            await githubWrite(accessToken, repoId, fileId, content)
          } else {
            await updateTextFile(accessToken, fileId, content)
          }
        }
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        rememberOutgoing(fileId, content)
        await queueOp({ type: 'write', fileId, content })
        rememberSaved(fileId, content, false)
        schedulePersist()
        return
      }
      rememberSaved(fileId, content, true)
      lastLocalSaveAt.current = Date.now()
      presenceRef.current?.broadcastSaved(fileId, content)
      if (activeFileIdRef.current === fileId) {
        setSaveStatus(offlineRef.current ? 'pending' : 'saved')
      }
      schedulePersist()
    },
    [ensureDriveToken, queueOp, rememberSaved, schedulePersist],
  )

  const insertTreeFile = useCallback(
    (id: string, parentId: string, fileName: string, mimeType: string): string => {
      const vaultId = vaultRef.current?.folderId ?? parentId
      const path = pathForNewChild(treeRef.current, vaultId, parentId, fileName)
      if (treeRef.current) {
        const node: VaultNode = {
          id,
          name: fileName,
          path,
          mimeType,
          isFolder: false,
          parentId,
        }
        const nextTree = insertVaultChild(treeRef.current, parentId, node)
        treeRef.current = nextTree
        setTree(nextTree)
      }
      if (localRef.current) ensureLocalPathId(path)
      return path
    },
    [],
  )

  const readFileBlob = useCallback(
    async (fileId: string): Promise<Blob> => {
      const node = findVaultNode(treeRef.current, fileId)
      const name = node?.name ?? ''
      const mime = node?.mimeType && node.mimeType.startsWith('image/')
        ? node.mimeType
        : mimeForImageName(name)
      if (demoRef.current) return demoReadBlob(fileId)
      if (localRef.current) return localReadBlob(fileId)
      const accessToken = await ensureDriveToken()
      if (sessionRef.current?.provider === 'github') {
        return githubReadBlob(accessToken, vaultRef.current?.folderId ?? '', fileId)
      }
      const blob = await downloadBinaryFile(accessToken, fileId)
      if (blob.type && blob.type !== 'application/octet-stream') return blob
      return new Blob([blob], { type: mime || blob.type })
    },
    [ensureDriveToken],
  )

  const createAttachment = useCallback(
    async (parentId: string, name: string, data: Blob): Promise<CreatedFile> => {
      const fileName = attachmentFileName(name, data.type)
      const mimeType = data.type || mimeForImageName(fileName)
      const github = !demoRef.current && !localRef.current && sessionRef.current?.provider === 'github'
      const buffer = await data.arrayBuffer()
      const blob = new Blob([buffer], { type: mimeType })
      const bytes = new Uint8Array(buffer)
      let file: DriveFile
      try {
        file = demoRef.current
          ? demoCreateBinary(parentId, fileName, await blobToDataUrl(blob), mimeType)
          : localRef.current
            ? await localCreateBinary(parentId, fileName, blob)
            : github
              ? await githubCreateBinary(
                  await ensureDriveToken(),
                  vaultRef.current!.folderId,
                  parentId,
                  fileName,
                  bytes,
                )
              : await createBinaryFile(await ensureDriveToken(), parentId, fileName, blob, mimeType)
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        const vaultId = vaultRef.current?.folderId ?? parentId
        const pathHint = pathForNewChild(treeRef.current, vaultId, parentId, fileName)
        const id = github
          ? githubPathId(vaultId, pathHint)
          : localRef.current
            ? ensureLocalPathId(pathHint)
            : newPendingId()
        await queueOp({
          type: 'create',
          tempId: id,
          parentId,
          name: fileName,
          content: await blobToDataUrl(blob),
          kind: 'image',
        })
        const path = insertTreeFile(id, parentId, fileName, mimeType)
        presenceRef.current?.broadcastRefresh()
        return { id, name: fileName, path }
      }
      const path = insertTreeFile(file.id, parentId, file.name || fileName, mimeType)
      if (!offlineRef.current) void refreshVault()
      presenceRef.current?.broadcastRefresh()
      return { id: file.id, name: file.name || fileName, path }
    },
    [ensureDriveToken, insertTreeFile, queueOp, refreshVault],
  )

  const duplicateFile = useCallback(
    async (fileId: string) => {
      const node = findVaultNode(treeRef.current, fileId)
      if (!node || node.isFolder) return
      const parentId = node.parentId ?? vaultRef.current?.folderId
      if (!parentId) return
      const parent = findVaultNode(treeRef.current, parentId) ?? treeRef.current
      const copyName = uniqueCopyName(node.name, childNames(parent))
      if (isImageFileName(node.name)) {
        const blob = await readFileBlob(fileId)
        const created = await createAttachment(parentId, copyName, blob)
        await openFile(created.id, { name: created.name, path: created.path })
        return
      }
      let content =
        contentCache.current.get(fileId) ?? indexRef.current.notesById.get(fileId)?.content
      if (content == null) {
        if (demoRef.current) content = demoRead(fileId)
        else if (localRef.current) content = await localRead(fileId)
        else {
          const accessToken = await ensureDriveToken()
          content =
            sessionRef.current?.provider === 'github'
              ? await githubRead(accessToken, vaultRef.current?.folderId ?? '', fileId)
              : await downloadTextFile(accessToken, fileId)
        }
      }
      const options: CreateFileOptions = { content, open: true }
      if (isBaseFileName(node.name)) await createBase(parentId, copyName, options)
      else if (isCanvasFileName(node.name)) await createCanvas(parentId, copyName, options)
      else await createNote(parentId, copyName, options)
    },
    [createAttachment, createBase, createCanvas, createNote, ensureDriveToken, openFile, readFileBlob],
  )

  const createDirectory = useCallback(
    async (parentId: string, name: string) => {
      const github = !demoRef.current && !localRef.current && sessionRef.current?.provider === 'github'
      const vaultId = vaultRef.current?.folderId ?? parentId
      const path = pathForNewChild(treeRef.current, vaultId, parentId, name)
      try {
        if (demoRef.current) demoCreateFolder(parentId, name)
        else if (localRef.current) await localCreateFolder(parentId, name)
        else if (github) {
          await githubCreateFolder(await ensureDriveToken(), vaultId, parentId, name)
        } else await createFolder(await ensureDriveToken(), parentId, name)
        if (!offlineRef.current) await refreshVault()
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        const id = github
          ? githubPathId(vaultId, path)
          : localRef.current
            ? ensureLocalPathId(path)
            : newPendingId()
        await queueOp({ type: 'mkdir', tempId: id, parentId, name })
        if (treeRef.current) {
          const node: VaultNode = {
            id,
            name,
            path,
            mimeType: 'application/vnd.google-apps.folder',
            isFolder: true,
            parentId,
            children: [],
          }
          const nextTree = insertVaultChild(treeRef.current, parentId, node)
          treeRef.current = nextTree
          setTree(nextTree)
        }
        setStatusMessage(`Folder created on this device — ${name}`)
      }
    },
    [ensureDriveToken, queueOp, refreshVault],
  )

  const openNoteByTitle = useCallback(
    async (title: string, fromPath?: string) => {
      const note = resolveNoteRef(indexRef.current, title, { fromPath })
      if (!note) return false
      await openFile(note.id)
      return true
    },
    [openFile],
  )

  const renameNode = useCallback(
    async (id: string, name: string) => {
      const existing = indexRef.current.notesById.get(id)
      const oldRef = existing
        ? { title: existing.title, path: existing.path, name: existing.name }
        : null
      const nextPath = existing
        ? existing.path.includes('/')
          ? `${existing.path.slice(0, existing.path.lastIndexOf('/') + 1)}${name}`
          : name
        : name
      const newRef = {
        title: noteTitleFromFileName(name),
        path: nextPath,
        name,
      }

      const isActive = activeFileIdRef.current === id
      let selfContent =
        (isActive ? editorContentRef.current : null) ??
        contentCache.current.get(id) ??
        existing?.content ??
        ''
      if (
        existing &&
        oldRef &&
        isMarkdownNoteName(oldRef.name) &&
        isMarkdownNoteName(name)
      ) {
        const heading = firstMarkdownH1(selfContent)
        if (heading && heading.toLowerCase() === oldRef.title.toLowerCase() && oldRef.title !== newRef.title) {
          selfContent = replaceFirstMarkdownH1(selfContent, newRef.title)
        }
      }
      if (oldRef && selfContent) {
        selfContent = rewriteLinksForRename(selfContent, oldRef, newRef)
      }

      try {
        if (demoRef.current) demoRename(id, name)
        else if (localRef.current) await localRename(id, name)
        else if (sessionRef.current?.provider === 'github') {
          await githubRename(await ensureDriveToken(), vaultRef.current!.folderId, id, name)
        } else await renameFile(await ensureDriveToken(), id, name)
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        await queueOp({ type: 'rename', fileId: id, name })
      }

      // Obsidian-style: rewrite wikilinks across the vault that pointed at the old name
      if (oldRef && (oldRef.title !== newRef.title || oldRef.path !== newRef.path)) {
        for (const note of indexRef.current.notesById.values()) {
          if (note.id === id) continue
          const nextContent = rewriteLinksForRename(note.content, oldRef, newRef)
          if (nextContent === note.content) continue
          try {
            await writeFileContent(note.id, nextContent)
          } catch {
            /* keep going — best-effort link updates */
          }
        }
      }

      if (treeRef.current) {
        const nextTree = renameVaultNode(treeRef.current, id, name)
        treeRef.current = nextTree
        setTree(nextTree)
      }

      let liveId = id
      if (sessionRef.current?.provider === 'github' && vaultRef.current) {
        const nextId = githubPathId(vaultRef.current.folderId, nextPath)
        if (nextId !== id) {
          remapLocalId(id, nextId)
          liveId = nextId
        }
      }

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== liveId && t.id !== id) return t
          return { ...t, id: liveId, name, path: nextPath }
        }),
      )
      const stillActive = activeFileIdRef.current === id || activeFileIdRef.current === liveId
      const liveNow = stillActive ? editorContentRef.current : selfContent
      let toPersist = selfContent
      if (stillActive && oldRef && isMarkdownNoteName(oldRef.name) && isMarkdownNoteName(name)) {
        const liveHeading = firstMarkdownH1(liveNow)
        if (liveHeading && liveHeading.toLowerCase() === oldRef.title.toLowerCase() && oldRef.title !== newRef.title) {
          toPersist = replaceFirstMarkdownH1(liveNow, newRef.title)
          editorContentRef.current = toPersist
          setEditorContentState(toPersist)
        } else {
          toPersist = liveNow
        }
      }
      if (toPersist) contentCache.current.set(liveId, toPersist)
      const currentNote = indexRef.current.notesById.get(liveId) ?? indexRef.current.notesById.get(id)
      if (currentNote) {
        const nextIndex = upsertNote(removeNote(indexRef.current, id), {
          ...currentNote,
          id: liveId,
          name,
          title: newRef.title,
          path: nextPath,
          content: toPersist || currentNote.content,
        })
        indexRef.current = nextIndex
        setIndex(nextIndex)
      }
      if (existing && toPersist && toPersist !== existing.content) {
        try {
          await writeFileContent(liveId, toPersist)
        } catch {
          /* heading rewrite is best-effort */
        }
      }
      if (activeFileIdRef.current === id && liveId !== id) {
        setActiveFileId(liveId)
      }
      schedulePersist()
    },
    [ensureDriveToken, writeFileContent, queueOp, remapLocalId, schedulePersist],
  )
  renameNodeRef.current = renameNode

  const moveNode = useCallback(
    async (id: string, destFolderId: string) => {
      const node = findVaultNode(treeRef.current, id)
      const dest = findVaultNode(treeRef.current, destFolderId)
      if (!node || !dest?.isFolder) return
      if (node.id === destFolderId) return
      if (node.id === vaultRef.current?.folderId) return
      if (isInsideVaultNode(treeRef.current, id, destFolderId)) return
      const currentParent = node.parentId ?? vaultRef.current?.folderId
      if (!currentParent) return
      const destNames = childNames(dest).filter((name) => {
        if (currentParent === destFolderId && name.toLowerCase() === node.name.toLowerCase()) return false
        return true
      })
      const nextName = uniqueAvailableName(node.name, destNames)
      if (currentParent === destFolderId && nextName === node.name) return

      const existing = indexRef.current.notesById.get(id)
      const oldRef = existing
        ? { title: existing.title, path: existing.path, name: existing.name }
        : { title: noteTitleFromFileName(node.name), path: node.path, name: node.name }
      const vaultId = vaultRef.current?.folderId ?? destFolderId
      const nextPath = pathForNewChild(treeRef.current, vaultId, destFolderId, nextName)
      const newRef = {
        title: noteTitleFromFileName(nextName),
        path: nextPath,
        name: nextName,
      }

      try {
        if (demoRef.current) {
          demoMove(id, destFolderId)
          if (nextName !== node.name) demoRename(id, nextName)
        } else if (localRef.current) {
          await localMove(id, destFolderId, nextName)
        } else if (sessionRef.current?.provider === 'github') {
          await githubMove(await ensureDriveToken(), vaultId, id, destFolderId, nextName)
        } else {
          const token = await ensureDriveToken()
          if (currentParent !== destFolderId) await moveFile(token, id, destFolderId, currentParent)
          if (nextName !== node.name) await renameFile(token, id, nextName)
        }
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        await queueOp({ type: 'move', fileId: id, parentId: destFolderId, name: nextName })
      }

      if (oldRef.path !== newRef.path || oldRef.name !== newRef.name) {
        for (const note of indexRef.current.notesById.values()) {
          if (note.id === id) continue
          const nextContent = rewriteLinksForRename(note.content, oldRef, newRef)
          if (nextContent === note.content) continue
          try {
            await writeFileContent(note.id, nextContent)
          } catch {
            /* best-effort link updates */
          }
        }
      }

      if (treeRef.current) {
        let nextTree = moveVaultNode(treeRef.current, id, destFolderId)
        if (nextName !== node.name) nextTree = renameVaultNode(nextTree, id, nextName)
        treeRef.current = nextTree
        setTree(nextTree)
      }

      let liveId = id
      if ((sessionRef.current?.provider === 'github' || localRef.current) && vaultRef.current) {
        const nextId = localRef.current
          ? ensureLocalPathId(nextPath)
          : githubPathId(vaultRef.current.folderId, nextPath)
        if (nextId !== id) {
          remapLocalId(id, nextId)
          liveId = nextId
        }
      }

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== liveId && t.id !== id) return t
          return { ...t, id: liveId, name: nextName, path: nextPath }
        }),
      )
      setIndex((prev) => {
        const current = prev.notesById.get(liveId) ?? prev.notesById.get(id)
        if (!current) return prev
        return upsertNote(removeNote(prev, id), {
          ...current,
          id: liveId,
          name: nextName,
          title: newRef.title,
          path: nextPath,
        })
      })
      if (activeFileIdRef.current === id && liveId !== id) {
        setActiveFileId(liveId)
      }
      schedulePersist()
      if (!offlineRef.current) await refreshVault()
    },
    [refreshVault, ensureDriveToken, writeFileContent, queueOp, remapLocalId, schedulePersist],
  )

  const deleteNode = useCallback(
    async (id: string) => {
      try {
        if (demoRef.current) demoTrash(id)
        else if (localRef.current) await localTrash(id)
        else if (sessionRef.current?.provider === 'github') {
          await githubDelete(await ensureDriveToken(), vaultRef.current!.folderId, id)
        } else await trashFile(await ensureDriveToken(), id)
      } catch (err) {
        if (!shouldQueueOffline(err)) throw err
        await queueOp({ type: 'delete', fileId: id })
      }
      contentCache.current.delete(id)
      presenceRef.current?.release(id)
      setFollowIds((prev) => (prev.includes(id) ? prev.filter((fileId) => fileId !== id) : prev))
      setNoteConflict((prev) => (prev?.fileId === id ? null : prev))
      if (treeRef.current) {
        const nextTree = removeVaultNode(treeRef.current, id)
        treeRef.current = nextTree
        setTree(nextTree)
      }
      const nextIndex = removeNote(indexRef.current, id)
      indexRef.current = nextIndex
      setIndex(nextIndex)
      setTabs((prev) => prev.filter((t) => t.id !== id))
      if (activeFileIdRef.current === id) {
        setActiveFileId(null)
        setEditorContentState('')
      }
      schedulePersist()
      if (!offlineRef.current) await refreshVault()
    },
    [refreshVault, ensureDriveToken, queueOp, schedulePersist],
  )

  const flushQueue = useCallback(async () => {
    if (syncingRef.current || demoRef.current) return
    if (browserOffline()) return
    const queue = await getQueue()
    if (!queue.length) {
      setPendingCount(0)
      return
    }
    syncingRef.current = true
    setStatusMessage('Syncing local changes…')
    try {
      const accessToken = localRef.current ? 'local' : await ensureDriveToken()
      const github = !localRef.current && sessionRef.current?.provider === 'github'
      const vaultId = vaultRef.current?.folderId ?? ''
      let remaining = [...queue]
      while (remaining.length) {
        const item = remaining[0]!
        const op = item.op
        let remapFrom: string | null = null
        let remapTo: string | null = null
        if (op.type === 'write') {
          if (localRef.current) await localWrite(op.fileId, op.content)
          else if (github) await githubWrite(accessToken, vaultId, op.fileId, op.content)
          else await updateTextFile(accessToken, op.fileId, op.content)
          markAcked(op.fileId, op.content)
        } else if (op.type === 'create') {
          if (op.kind === 'image') {
            const blob = await dataUrlToBlob(op.content)
            const bytes = new Uint8Array(await blob.arrayBuffer())
            const mimeType = blob.type || mimeForImageName(op.name)
            const file = localRef.current
              ? await localCreateBinary(op.parentId, op.name, blob)
              : github
                ? await githubCreateBinary(accessToken, vaultId, op.parentId, op.name, bytes)
                : await createBinaryFile(accessToken, op.parentId, op.name, blob, mimeType)
            if (file.id !== op.tempId) {
              remapLocalId(op.tempId, file.id)
              remapFrom = op.tempId
              remapTo = file.id
            }
          } else {
            const mimeType =
              op.kind === 'base'
                ? 'application/x-obsidian-base'
                : op.kind === 'canvas'
                  ? 'application/x-obsidian-canvas'
                  : 'text/markdown'
            const file = localRef.current
              ? await localCreateNote(op.parentId, op.name, op.content)
              : github
                ? await githubCreateNote(accessToken, vaultId, op.parentId, op.name, op.content)
                : op.kind === 'note'
                  ? await createMarkdownFile(accessToken, op.parentId, op.name, op.content)
                  : await createTextFile(accessToken, op.parentId, op.name, op.content, mimeType)
            if (file.id !== op.tempId) {
              remapLocalId(op.tempId, file.id)
              remapFrom = op.tempId
              remapTo = file.id
            }
          }
        } else if (op.type === 'mkdir') {
          const file = localRef.current
            ? await localCreateFolder(op.parentId, op.name)
            : github
              ? await githubCreateFolder(accessToken, vaultId, op.parentId, op.name)
              : await createFolder(accessToken, op.parentId, op.name)
          if (file.id !== op.tempId) {
            remapLocalId(op.tempId, file.id)
            remapFrom = op.tempId
            remapTo = file.id
          }
        } else if (op.type === 'rename') {
          if (localRef.current) await localRename(op.fileId, op.name)
          else if (github) await githubRename(accessToken, vaultId, op.fileId, op.name)
          else await renameFile(accessToken, op.fileId, op.name)
        } else if (op.type === 'move') {
          if (localRef.current) await localMove(op.fileId, op.parentId, op.name)
          else if (github) await githubMove(accessToken, vaultId, op.fileId, op.parentId, op.name)
          else {
            const current = findVaultNode(treeRef.current, op.fileId)
            const fromParent = current?.parentId ?? vaultId
            if (fromParent !== op.parentId) await moveFile(accessToken, op.fileId, op.parentId, fromParent)
            if (op.name && current && op.name !== current.name) await renameFile(accessToken, op.fileId, op.name)
          }
        } else if (op.type === 'delete') {
          if (localRef.current) await localTrash(op.fileId)
          else if (github) await githubDelete(accessToken, vaultId, op.fileId)
          else await trashFile(accessToken, op.fileId)
        }
        remaining = remaining.slice(1)
        if (remapFrom && remapTo) remaining = remapMutationIds(remaining, remapFrom, remapTo)
        await setQueue(remaining)
        setPendingCount(remaining.length)
      }
      setOffline(false)
      const active = activeFileIdRef.current
      const acked = active ? ackedContentRef.current.get(resolveLiveId(active)) : undefined
      if (
        active &&
        acked != null &&
        normalizeNoteText(editorContentRef.current) !== acked
      ) {
        setSaveStatus('unsaved')
      } else {
        setSaveStatus('saved')
      }
      setStatusMessage('Synced')
      await persistNow()
    } catch (err) {
      if (shouldQueueOffline(err)) {
        setOffline(true)
        setStatusMessage('Still offline — changes kept on this device')
      } else {
        setError(err instanceof Error ? err.message : 'Failed to sync local changes')
      }
    } finally {
      syncingRef.current = false
    }
  }, [ensureDriveToken, persistNow, remapLocalId])

  const syncPending = useCallback(async () => {
    await flushQueue()
    if (!offlineRef.current) await refreshVault()
  }, [flushQueue, refreshVault])

  const resumeOffline = useCallback(async () => {
    const snapshot = await loadSnapshot()
    if (!snapshot) {
      setError('No offline vault is stored on this device')
      return
    }
    applySnapshot(snapshot)
    setOffline(true)
    setPendingCount((await getQueue()).length)
    setStatusMessage(`Offline — ${snapshot.vault.folderName}`)
  }, [applySnapshot])

  const grantLocalAccess = useCallback(async () => {
    const granted = await requestLocalVaultPermission()
    if (!granted) {
      setError('Folder access was not granted')
      setLocalPermissionNeeded(true)
      return
    }
    setLocalPermissionNeeded(false)
    setError(null)
    await flushQueue()
    await refreshVault()
  }, [flushQueue, refreshVault])

  const readRemoteText = useCallback(
    async (fileId: string): Promise<string | null> => {
      try {
        if (demoRef.current) return demoRead(fileId)
        if (localRef.current) return await localRead(fileId)
        const accessToken = await ensureDriveToken()
        if (sessionRef.current?.provider === 'github') {
          const repoId = vaultRef.current?.folderId
          if (!repoId) return null
          return await githubRead(accessToken, repoId, fileId)
        }
        return await downloadTextFile(accessToken, fileId)
      } catch {
        return null
      }
    },
    [ensureDriveToken],
  )

  const reconcileOpenNotes = useCallback(async (onlyId?: string) => {
    if (offlineRef.current || browserOffline()) return
    if (saveInFlight.current) return
    if (Date.now() - lastLocalSaveAt.current < RECONCILE_GRACE_MS) return
    const presence = presenceRef.current
    const ids = onlyId
      ? [onlyId]
      : [...new Set(
          [activeFileIdRef.current, ...tabsRef.current.map((tab) => tab.id)].filter(
            (id): id is string => Boolean(id),
          ),
        )]
    for (const fileId of ids) {
      if (presence?.following(fileId)) continue
      const remote = await readRemoteText(fileId)
      if (remote == null) continue
      const local =
        fileId === activeFileIdRef.current
          ? editorContentRef.current
          : contentCache.current.get(fileId)
      if (local == null) continue
      const liveId = resolveLiveId(fileId)
      const acked = ackedContentRef.current.get(liveId)
      const prevAcked = prevAckedRef.current.get(liveId)
      const outgoing = outgoingFor(liveId)
      const remoteNorm = normalizeNoteText(remote)
      const localNorm = normalizeNoteText(local)
      if (remoteNorm === localNorm) {
        if (!ackedContentRef.current.has(liveId)) markAcked(fileId, local)
        continue
      }
      if (isOwnVaultEcho(remote, acked, prevAcked, outgoing)) {
        if (fileIsDirty(fileId) || localNorm !== remoteNorm) {
          void saveActiveIfDirtyRef.current(fileId)
        }
        continue
      }
      if (!isForeignVaultChange(local, remote, acked, prevAcked, outgoing)) {
        if (fileIsDirty(fileId)) void saveActiveIfDirtyRef.current(fileId)
        continue
      }
      if (wouldDropLocalEdits(local, remote, acked)) {
        if (suppressedRemoteRef.current.get(fileId) === remoteNorm) continue
        if (fileId === activeFileIdRef.current) {
          setNoteConflict({ fileId, remote, local })
        }
        continue
      }
      applyingPeerRef.current = true
      contentCache.current.set(fileId, remote)
      markAcked(fileId, remote)
      const existing = indexRef.current.notesById.get(fileId)
      if (existing) {
        const note = noteFromFile(
          {
            id: fileId,
            name: existing.name,
            mimeType: mimeForVaultName(existing.name),
            modifiedTime: new Date().toISOString(),
          },
          existing.path,
          remote,
        )
        const nextIndex = upsertNote(indexRef.current, note)
        indexRef.current = nextIndex
        setIndex(nextIndex)
      }
      if (activeFileIdRef.current === fileId) {
        editorContentRef.current = remote
        setEditorContentState(remote)
        setSaveStatus('saved')
        setTabs((prev) => prev.map((tab) => (tab.id === fileId ? { ...tab, dirty: false } : tab)))
        setNoteConflict((prev) => (prev?.fileId === fileId ? null : prev))
        setStatusMessage('Updated from another device')
      }
      window.setTimeout(() => {
        applyingPeerRef.current = false
      }, 0)
    }
  }, [fileIsDirty, readRemoteText])

  reconcileOpenNotesRef.current = (onlyId?: string) => reconcileOpenNotes(onlyId)

  const takeOverNote = useCallback(async () => {
    const fileId = activeFileIdRef.current
    if (!fileId) return
    const ok = await presenceRef.current?.claim(fileId)
    if (!ok) {
      setStatusMessage('Still open in another window')
      return
    }
    setFollowIds((prev) => prev.filter((id) => id !== fileId))
    setStatusMessage('Editing here')
  }, [])

  const resolveNoteConflict = useCallback(
    (choice: 'keep' | 'theirs') => {
      const conflict = noteConflict
      if (!conflict) return
      if (choice === 'theirs') {
        applyingPeerRef.current = true
        contentCache.current.set(conflict.fileId, conflict.remote)
        if (activeFileIdRef.current === conflict.fileId) {
          editorContentRef.current = conflict.remote
          setEditorContentState(conflict.remote)
        }
        rememberSaved(conflict.fileId, conflict.remote, true)
        window.setTimeout(() => {
          applyingPeerRef.current = false
        }, 0)
        setNoteConflict(null)
        setStatusMessage('Loaded the other copy')
        return
      }
      const live =
        conflict.fileId === activeFileIdRef.current
          ? editorContentRef.current
          : contentCache.current.get(conflict.fileId)
      const mine = preferredMine(live, conflict.local, conflict.remote)
      applyingPeerRef.current = true
      contentCache.current.set(conflict.fileId, mine)
      if (activeFileIdRef.current === conflict.fileId) {
        editorContentRef.current = mine
        setEditorContentState(mine)
        setSaveStatus('unsaved')
        setTabs((prev) =>
          prev.map((tab) => (tab.id === conflict.fileId ? { ...tab, dirty: true } : tab)),
        )
      }
      window.setTimeout(() => {
        applyingPeerRef.current = false
      }, 0)
      suppressedRemoteRef.current.set(conflict.fileId, normalizeNoteText(conflict.remote))
      setNoteConflict(null)
      void (async () => {
        try {
          await writeVaultText(conflict.fileId, mine)
          if (activeFileIdRef.current === conflict.fileId) {
            if (normalizeNoteText(editorContentRef.current) === normalizeNoteText(mine)) {
              setSaveStatus(offlineRef.current ? 'pending' : 'saved')
            }
          }
        } catch (err) {
          if (shouldQueueOffline(err)) {
            rememberOutgoing(conflict.fileId, mine)
            rememberSaved(conflict.fileId, mine, false)
            await queueOp({ type: 'write', fileId: conflict.fileId, content: mine })
            if (activeFileIdRef.current === conflict.fileId) {
              setSaveStatus('pending')
              setError(null)
            }
          } else if (activeFileIdRef.current === conflict.fileId) {
            setSaveStatus('error')
            setError(err instanceof Error ? err.message : 'Save failed')
          }
        }
      })()
      setStatusMessage('Keeping this copy')
    },
    [noteConflict, queueOp, rememberSaved, writeVaultText],
  )

  useEffect(() => {
    function onOnline() {
      setOffline(false)
      void (async () => {
        await flushQueue()
        if (vaultRef.current) await refreshVault()
        await reconcileOpenNotes()
      })()
    }
    function onOffline() {
      setOffline(true)
      setStatusMessage('Offline — edits saved on this device')
    }
    function onVisible() {
      if (document.visibilityState === 'visible') {
        void (async () => {
          if (navigator.onLine) await flushQueue()
          await reconcileOpenNotes()
        })()
        return
      }
      const fileId = activeFileIdRef.current
      if (fileId) void saveActiveIfDirtyRef.current(fileId)
    }
    function onFocus() {
      void (async () => {
        if (navigator.onLine) await flushQueue()
        await reconcileOpenNotes()
      })()
    }
    function onPageHide() {
      const fileId = activeFileIdRef.current
      if (fileId) void saveActiveIfDirtyRef.current(fileId)
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('focus', onFocus)
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [flushQueue, refreshVault, reconcileOpenNotes])

  const noteFollow = Boolean(activeFileId && followIds.includes(activeFileId))

  const value = useMemo(
    () => ({
      bootstrapping,
      session,
      demo,
      local,
      connecting,
      vault,
      tree,
      index,
      loadingVault,
      activeFileId,
      editorEpoch,
      tabs,
      editorContent,
      viewMode,
      leftPanel,
      rightPanel,
      saveStatus,
      error,
      statusMessage,
      searchQuery,
      localGraph,
      revealRequest,
      titleSelectRequest,
      treeExpandRequest,
      offline,
      pendingCount,
      offlineResume,
      localPermissionNeeded,
      noteFollow,
      noteConflict,
      connect,
      connectGithub,
      connectLocal,
      startDemo,
      disconnect,
      setVault,
      clearVault,
      refreshVault,
      openFile,
      closeTab,
      closeOtherTabs,
      closeAllTabs,
      closeTabsToTheRight,
      goBack,
      goForward,
      undoCloseTab,
      setEditorContent,
      saveActiveFile,
      syncFilenameFromHeading,
      createNote,
      createBase,
      createCanvas,
      createDirectory,
      duplicateFile,
      renameNode,
      moveNode,
      deleteNode,
      writeFileContent,
      readFileBlob,
      createAttachment,
      setViewMode,
      setLeftPanel,
      setRightPanel,
      setSearchQuery,
      setLocalGraph,
      revealInNavigation,
      expandAllFolders,
      collapseAllFolders,
      openNoteByTitle,
      setError,
      resumeOffline,
      syncPending,
      grantLocalAccess,
      takeOverNote,
      resolveNoteConflict,
      authProvider: demo || local ? null : session?.provider ?? null,
    }),
    [
      bootstrapping,
      session,
      demo,
      local,
      connecting,
      vault,
      tree,
      index,
      loadingVault,
      activeFileId,
      editorEpoch,
      tabs,
      editorContent,
      viewMode,
      leftPanel,
      rightPanel,
      saveStatus,
      error,
      statusMessage,
      searchQuery,
      localGraph,
      revealRequest,
      titleSelectRequest,
      treeExpandRequest,
      offline,
      pendingCount,
      offlineResume,
      localPermissionNeeded,
      noteFollow,
      noteConflict,
      connect,
      connectGithub,
      connectLocal,
      startDemo,
      disconnect,
      setVault,
      clearVault,
      refreshVault,
      openFile,
      closeTab,
      closeOtherTabs,
      closeAllTabs,
      closeTabsToTheRight,
      goBack,
      goForward,
      undoCloseTab,
      setEditorContent,
      saveActiveFile,
      syncFilenameFromHeading,
      createNote,
      createBase,
      createCanvas,
      createDirectory,
      duplicateFile,
      renameNode,
      moveNode,
      deleteNode,
      writeFileContent,
      readFileBlob,
      createAttachment,
      setViewMode,
      setLeftPanel,
      setRightPanel,
      setSearchQuery,
      setLocalGraph,
      revealInNavigation,
      expandAllFolders,
      collapseAllFolders,
      openNoteByTitle,
      resumeOffline,
      syncPending,
      grantLocalAccess,
      takeOverNote,
      resolveNoteConflict,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppState & AppActions {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}

function treeFindName(node: VaultNode | null, id: string): string | null {
  if (!node) return null
  if (node.id === id) return node.name
  for (const child of node.children ?? []) {
    const found = treeFindName(child, id)
    if (found) return found
  }
  return null
}

function treeFindPath(node: VaultNode | null, id: string): string | null {
  if (!node) return null
  if (node.id === id) return node.path || node.name
  for (const child of node.children ?? []) {
    const found = treeFindPath(child, id)
    if (found) return found
  }
  return null
}
