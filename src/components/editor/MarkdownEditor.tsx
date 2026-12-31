import CodeMirror from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { search } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { oneDark } from '@codemirror/theme-one-dark'
import { useEffect, useMemo, useRef } from 'react'
import { firstMarkdownH1Range } from '../../lib/noteNames'
import { useApp } from '../../hooks/useApp'
import { useTheme } from '../../hooks/useTheme'
import { isBaseFileName } from '../../lib/bases'
import { isCanvasFileName } from '../../lib/canvas'
import { isImageFileName } from '../../lib/media'
import { useVaultMediaSrc } from '../../hooks/useVaultMedia'
import { applyCmCommand } from '../../lib/cmCommands'
import { subscribeEditor } from '../../lib/editorBridge'
import { bodyLineToSourceLine, scrollPreviewHeading, subscribeHeadingJump } from '../../lib/headingJump'
import {
  imageFilesFromDataTransfer,
  isImageOnlyTransfer,
  useInsertVaultImages,
  wikiImageEmbed,
} from '../../lib/editorImages'
import { BaseViewer } from '../bases/BaseViewer'
import { CanvasViewer } from '../canvas/CanvasViewer'
import { WysiwygEditor } from './WysiwygEditor'
import { MarkdownWithBases } from './MarkdownWithBases'
import { PropertiesEditor } from './PropertiesEditor'
import './MarkdownEditor.css'

const editorChrome = EditorView.theme({
  '&': { height: '100%', width: '100%', maxWidth: '100%' },
  '.cm-scroller': { overflow: 'auto', width: '100%', maxWidth: '100%' },
  '.cm-content': { maxWidth: '100%' },
})

function SourceEditor({
  value,
  onChange,
  theme,
  lineNumbers,
  editable = true,
}: {
  value: string
  onChange: (value: string) => void
  theme: 'light' | typeof oneDark
  lineNumbers: boolean
  editable?: boolean
}) {
  const { activeFileId, titleSelectRequest, saveActiveFile, noteFollow } = useApp()
  const insertVaultImages = useInsertVaultImages()
  const viewRef = useRef<EditorView | null>(null)
  const handledTitleSelect = useRef<number | null>(null)
  const insertImagesRef = useRef<(files: File[], view: EditorView) => void>(() => {})
  insertImagesRef.current = (files, view) => {
    if (noteFollow || !editable) return
    void insertVaultImages(files).then((created) => {
      if (!created.length) return
      const snippet = created.map((file) => wikiImageEmbed(file.name)).join('\n\n')
      view.dispatch(view.state.replaceSelection(snippet.endsWith('\n') ? snippet : `${snippet}\n`))
      onChange(view.state.doc.toString())
      void saveActiveFile()
    })
  }
  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      editorChrome,
      search(),
      EditorView.domEventHandlers({
        paste(event, view) {
          if (!isImageOnlyTransfer(event.clipboardData)) return false
          event.preventDefault()
          insertImagesRef.current(imageFilesFromDataTransfer(event.clipboardData), view)
          return true
        },
        drop(event, view) {
          const files = imageFilesFromDataTransfer(event.dataTransfer)
          if (!files.length) return false
          event.preventDefault()
          insertImagesRef.current(files, view)
          return true
        },
        dragover(event) {
          if (!imageFilesFromDataTransfer(event.dataTransfer).length) return false
          event.preventDefault()
          return true
        },
      }),
    ],
    [],
  )

  function selectTitleInView(view: EditorView, token: number) {
    if (handledTitleSelect.current === token) return
    const range = firstMarkdownH1Range(view.state.doc.toString())
    handledTitleSelect.current = token
    if (range) view.dispatch({ selection: { anchor: range.from, head: range.to } })
    view.focus()
  }

  useEffect(() => {
    return subscribeEditor((cmd) => {
      const view = viewRef.current
      if (!view) return false
      return applyCmCommand(view, cmd)
    })
  }, [])

  useEffect(() => {
    return subscribeHeadingJump((detail) => {
      const view = viewRef.current
      if (!view) return
      applyCmCommand(view, { type: 'jump-heading', line: bodyLineToSourceLine(value, detail.line) })
    })
  }, [value])

  useEffect(() => {
    if (!titleSelectRequest || titleSelectRequest.id !== activeFileId) return
    const view = viewRef.current
    if (!view) return
    selectTitleInView(view, titleSelectRequest.n)
  }, [titleSelectRequest, activeFileId, value])

  return (
    <CodeMirror
      value={value}
      height="100%"
      width="100%"
      theme={theme}
      extensions={extensions}
      onChange={onChange}
      editable={editable}
      readOnly={!editable}
      onCreateEditor={(view) => {
        viewRef.current = view
        if (titleSelectRequest && titleSelectRequest.id === activeFileId) {
          selectTitleInView(view, titleSelectRequest.n)
        }
      }}
      basicSetup={{
        lineNumbers,
        foldGutter: lineNumbers,
        highlightActiveLine: true,
      }}
    />
  )
}

export function MarkdownEditor() {
  const {
    editorContent,
    setEditorContent,
    viewMode,
    openNoteByTitle,
    index,
    activeFileId,
    editorEpoch,
    tabs,
    noteFollow,
  } = useApp()
  const { theme } = useTheme()

  const activeName = tabs.find((t) => t.id === activeFileId)?.name
    ?? index.notesById.get(activeFileId ?? '')?.name
    ?? ''
  const isBase = isBaseFileName(activeName)
  const isCanvas = isCanvasFileName(activeName)
  const isImage = isImageFileName(activeName)
  const imagePath = tabs.find((t) => t.id === activeFileId)?.path ?? activeName

  const editorTheme = theme === 'dark' ? oneDark : 'light'

  if (!activeFileId) {
    return (
      <div className="editor-empty">
        <h2>No file open</h2>
        <p>Open a note from the file explorer, or a canvas from the left ribbon.</p>
      </div>
    )
  }

  if (isCanvas) {
    return (
      <CanvasViewer
        key={activeFileId}
        content={editorContent}
        onChange={setEditorContent}
        readOnly={noteFollow}
      />
    )
  }

  if (isImage) {
    return <ImagePreview key={activeFileId} path={imagePath} name={activeName} />
  }

  if (isBase) {
    return (
      <BaseViewer
        key={activeFileId}
        content={editorContent}
        onChange={setEditorContent}
        thisFileId={activeFileId}
        readOnly={noteFollow}
      />
    )
  }

  const noteBody =
    viewMode === 'reading' ? (
      <ReadingNote
        key={editorEpoch}
        content={editorContent}
        thisFileId={activeFileId}
        onInternalClick={(title) =>
          void openNoteByTitle(title, index.notesById.get(activeFileId)?.path)
        }
      />
    ) : viewMode === 'wysiwyg' ? (
      <WysiwygEditor key={editorEpoch} />
    ) : viewMode === 'live' ? (
      <div className="live-split">
        <div className="editor-pane">
          <SourceEditor
            key={editorEpoch}
            value={editorContent}
            onChange={setEditorContent}
            theme={editorTheme}
            lineNumbers={false}
            editable={!noteFollow}
          />
        </div>
        <div className="preview-pane">
          <MarkdownWithBases
            content={editorContent}
            thisFileId={activeFileId}
            onInternalClick={(title) =>
              void openNoteByTitle(title, index.notesById.get(activeFileId)?.path)
            }
          />
        </div>
      </div>
    ) : (
      <div className="editor-pane full">
        <SourceEditor
          key={editorEpoch}
          value={editorContent}
          onChange={setEditorContent}
          theme={editorTheme}
          lineNumbers
          editable={!noteFollow}
        />
      </div>
    )

  return (
    <div className="note-shell">
      <PropertiesEditor readOnly={noteFollow || viewMode === 'reading'} />
      <div className="note-shell-body">{noteBody}</div>
    </div>
  )
}

function ReadingNote({
  content,
  thisFileId,
  onInternalClick,
}: {
  content: string
  thisFileId: string | null
  onInternalClick: (title: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    return subscribeHeadingJump((detail) => {
      scrollPreviewHeading(rootRef.current, detail.index)
    })
  }, [])
  return (
    <div ref={rootRef} className="reading-scroll">
      <MarkdownWithBases content={content} thisFileId={thisFileId ?? undefined} onInternalClick={onInternalClick} />
    </div>
  )
}

function ImagePreview({ path, name }: { path: string; name: string }) {
  const src = useVaultMediaSrc(path)
  return (
    <div className="image-preview">
      {src ? (
        <img src={src} alt={name} />
      ) : (
        <p>Could not load this image. It may be missing from the vault or unavailable offline.</p>
      )}
    </div>
  )
}
