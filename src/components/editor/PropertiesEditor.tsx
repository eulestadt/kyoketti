import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react'
import { useApp } from '../../hooks/useApp'
import { parseYamlFrontmatter, writeYamlFrontmatter } from '../../lib/bases/frontmatter'
import {
  ADD_FILE_PROPERTY_EVENT,
  markPropertiesEditorMounted,
} from '../../lib/propertiesUi'
import { formatPropertyValue, parsePropertyValue } from '../../lib/propertyValues'
import { loadWysiwygToolbarVisible, WYSIWYG_TOOLBAR_EVENT } from '../../lib/wysiwygToolbar'
import './PropertiesEditor.css'

type DraftRow = { id: number; key: string; value: string }

export function PropertiesEditor({ readOnly = false }: { readOnly?: boolean }) {
  const { editorContent, setEditorContent, noteFollow, activeFileId } = useApp()
  const parsed = useMemo(() => parseYamlFrontmatter(editorContent), [editorContent])
  const keys = Object.keys(parsed.frontmatter)
  const locked = readOnly || noteFollow
  const [open, setOpen] = useState(keys.length > 0)
  const [drafts, setDrafts] = useState<DraftRow[]>([])
  const [toolbarVisible, setToolbarVisible] = useState(loadWysiwygToolbarVisible)
  const nextDraftId = useRef(1)
  const keyInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => markPropertiesEditorMounted(), [])

  useEffect(() => {
    setDrafts([])
  }, [activeFileId])

  useEffect(() => {
    setOpen(keys.length > 0)
  }, [activeFileId, keys.length])

  useEffect(() => {
    function onAdd() {
      if (locked) return
      setOpen(true)
      setDrafts((rows) => [...rows, { id: nextDraftId.current++, key: '', value: '' }])
      requestAnimationFrame(() => keyInputRef.current?.focus())
    }
    window.addEventListener(ADD_FILE_PROPERTY_EVENT, onAdd)
    return () => window.removeEventListener(ADD_FILE_PROPERTY_EVENT, onAdd)
  }, [locked])

  useEffect(() => {
    function syncToolbar() {
      setToolbarVisible(loadWysiwygToolbarVisible())
    }
    window.addEventListener(WYSIWYG_TOOLBAR_EVENT, syncToolbar)
    return () => window.removeEventListener(WYSIWYG_TOOLBAR_EVENT, syncToolbar)
  }, [])

  function commitFrontmatter(next: Record<string, unknown>) {
    setEditorContent(writeYamlFrontmatter(next, parsed.body))
  }

  function renameKey(oldKey: string, nextKey: string) {
    const name = nextKey.trim()
    if (!name || name === oldKey) return
    if (name in parsed.frontmatter) return
    const next: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(parsed.frontmatter)) {
      next[key === oldKey ? name : key] = value
    }
    commitFrontmatter(next)
  }

  function setValue(key: string, raw: string) {
    commitFrontmatter({
      ...parsed.frontmatter,
      [key]: parsePropertyValue(raw, parsed.frontmatter[key]),
    })
  }

  function removeKey(key: string) {
    const next = { ...parsed.frontmatter }
    delete next[key]
    commitFrontmatter(next)
  }

  function addProperty() {
    if (locked) return
    setOpen(true)
    setDrafts((rows) => [...rows, { id: nextDraftId.current++, key: '', value: '' }])
    requestAnimationFrame(() => keyInputRef.current?.focus())
  }

  function commitDraft(id: number) {
    const row = drafts.find((item) => item.id === id)
    if (!row) return
    const name = row.key.trim()
    if (!name) return
    if (name in parsed.frontmatter) {
      setDrafts((rows) => rows.filter((item) => item.id !== id))
      return
    }
    setDrafts((rows) => rows.filter((item) => item.id !== id))
    commitFrontmatter({
      ...parsed.frontmatter,
      [name]: parsePropertyValue(row.value, undefined),
    })
  }

  if (!toolbarVisible) return null
  if (keys.length === 0 && drafts.length === 0) return null

  return (
    <section className={`properties-editor ${open ? 'open' : ''}`}>
      <header className="properties-editor-header">
        <button
          type="button"
          className="properties-editor-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          Properties
          {keys.length > 0 && <span className="properties-editor-count">{keys.length}</span>}
        </button>
        {!locked && (
          <button type="button" className="properties-editor-add" title="Add file property" onClick={addProperty}>
            <Plus size={14} />
          </button>
        )}
      </header>
      {open && (
        <div className="properties-editor-body">
          {keys.map((key) => (
            <PropertyRow
              key={key}
              name={key}
              value={parsed.frontmatter[key]}
              locked={locked}
              onRename={(next) => renameKey(key, next)}
              onValue={(raw) => setValue(key, raw)}
              onRemove={() => removeKey(key)}
            />
          ))}
          {drafts.map((row, index) => (
            <div
              key={row.id}
              className="properties-editor-row"
              onBlur={(e) => {
                const next = e.relatedTarget
                if (next instanceof Node && e.currentTarget.contains(next)) return
                commitDraft(row.id)
              }}
            >
              <input
                ref={index === drafts.length - 1 ? keyInputRef : undefined}
                className="properties-editor-key"
                value={row.key}
                aria-label="New property name"
                placeholder="Property"
                onChange={(e) => {
                  setDrafts((rows) => rows.map((item) => (item.id === row.id ? { ...item, key: e.target.value } : item)))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.currentTarget.parentElement?.querySelector('.properties-editor-value') as HTMLInputElement | null)?.focus()
                }}
              />
              <input
                className="properties-editor-value"
                value={row.value}
                aria-label="New property value"
                placeholder="Value"
                onChange={(e) => {
                  setDrafts((rows) =>
                    rows.map((item) => (item.id === row.id ? { ...item, value: e.target.value } : item)),
                  )
                }}
              />
              <button
                type="button"
                title="Cancel"
                onClick={() => setDrafts((rows) => rows.filter((item) => item.id !== row.id))}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function PropertyRow({
  name,
  value,
  locked,
  onRename,
  onValue,
  onRemove,
}: {
  name: string
  value: unknown
  locked: boolean
  onRename: (next: string) => void
  onValue: (raw: string) => void
  onRemove: () => void
}) {
  const [keyDraft, setKeyDraft] = useState(name)
  const [valueDraft, setValueDraft] = useState(formatPropertyValue(value))

  useEffect(() => setKeyDraft(name), [name])
  useEffect(() => setValueDraft(formatPropertyValue(value)), [value])

  return (
    <div className="properties-editor-row">
      <input
        className="properties-editor-key"
        value={keyDraft}
        disabled={locked}
        aria-label="Property name"
        onChange={(e) => setKeyDraft(e.target.value)}
        onBlur={() => onRename(keyDraft)}
      />
      <input
        className="properties-editor-value"
        value={valueDraft}
        disabled={locked}
        aria-label={`${name} value`}
        onChange={(e) => setValueDraft(e.target.value)}
        onBlur={() => onValue(valueDraft)}
      />
      {!locked && (
        <button type="button" title={`Remove ${name}`} onClick={onRemove}>
          <X size={13} />
        </button>
      )}
    </div>
  )
}
