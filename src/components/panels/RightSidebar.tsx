import { useMemo } from 'react'
import { ArrowUpRight, Link2, List, ListTree, Tag } from 'lucide-react'
import { useApp } from '../../hooks/useApp'
import { parseYamlFrontmatter } from '../../lib/bases/frontmatter'
import { jumpToHeading } from '../../lib/headingJump'
import { buildOutline } from '../../lib/markdown'
import { formatPropertyValue } from '../../lib/propertyValues'
import { findUnlinkedMentions } from '../../lib/unlinkedMentions'
import { resolveNoteRef } from '../../lib/vaultIndex'
import { compactItems, ContextMenu, useContextMenu } from '../ui/ContextMenu'
import { noteMenuItems } from '../ui/noteMenu'
import { copyText } from '../../lib/clipboard'
import type { NoteMeta } from '../../types'
import './RightSidebar.css'

type SidebarMenu =
  | { kind: 'note'; note: NoteMeta }
  | { kind: 'heading'; text: string }
  | { kind: 'tag'; tag: string; ids: string[] }

export function RightSidebar() {
  const {
    rightPanel,
    activeFileId,
    index,
    editorContent,
    openFile,
    setRightPanel,
    setLeftPanel,
    setSearchQuery,
    renameNode,
    deleteNode,
    duplicateFile,
  } = useApp()
  const { menu, open, close } = useContextMenu<SidebarMenu>()

  const backlinks = useMemo(() => {
    if (!activeFileId) return []
    const ids = index.backlinks.get(activeFileId) ?? []
    return ids.map((id) => index.notesById.get(id)).filter(Boolean)
  }, [activeFileId, index])

  const outline = useMemo(() => buildOutline(editorContent), [editorContent])

  const unlinked = useMemo(() => {
    if (!activeFileId) return []
    const note = index.notesById.get(activeFileId)
    if (!note) return []
    const linkedIds = backlinks.flatMap((item) => (item ? [item.id] : []))
    return findUnlinkedMentions(index.notesById.values(), note, linkedIds)
  }, [activeFileId, backlinks, index.notesById])

  const outgoing = useMemo(() => {
    if (!activeFileId) return []
    const note = index.notesById.get(activeFileId)
    if (!note) return []
    return note.links.map((ref) => ({
      ref,
      target: resolveNoteRef(index, ref, { fromPath: note.path }),
    }))
  }, [activeFileId, index])

  const tags = useMemo(() => {
    return [...index.tags.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tag, ids]) => ({ tag, count: ids.length, ids }))
  }, [index.tags])

  const fileProperties = useMemo(() => {
    const { frontmatter } = parseYamlFrontmatter(editorContent)
    return Object.entries(frontmatter)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ key, value: formatPropertyValue(value) }))
  }, [editorContent])

  const vaultProperties = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const note of index.notesById.values()) {
      for (const key of Object.keys(note.frontmatter)) {
        const ids = map.get(key) ?? []
        ids.push(note.id)
        map.set(key, ids)
      }
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, ids]) => ({ key, count: ids.length, ids }))
  }, [index.notesById])

  if (!rightPanel) return null

  return (
    <aside className="right-sidebar">
      <div className="right-tabs">
        <button
          className={rightPanel === 'backlinks' ? 'active' : ''}
          title="Backlinks"
          aria-label="Backlinks"
          onClick={() => setRightPanel('backlinks')}
        >
          <Link2 size={15} />
        </button>
        <button
          className={rightPanel === 'outgoing' ? 'active' : ''}
          title="Outgoing links"
          aria-label="Outgoing links"
          onClick={() => setRightPanel('outgoing')}
        >
          <ArrowUpRight size={15} />
        </button>
        <button
          className={rightPanel === 'outline' ? 'active' : ''}
          title="Outline"
          aria-label="Outline"
          onClick={() => setRightPanel('outline')}
        >
          <ListTree size={15} />
        </button>
        <button
          className={rightPanel === 'tags' ? 'active' : ''}
          title="Tags"
          aria-label="Tags"
          onClick={() => setRightPanel('tags')}
        >
          <Tag size={15} />
        </button>
        <button
          className={rightPanel === 'properties' ? 'active' : ''}
          title="Properties"
          aria-label="Properties"
          onClick={() => setRightPanel('properties')}
        >
          <List size={15} />
        </button>
      </div>

      {rightPanel === 'backlinks' && (
        <div className="right-body">
          <h3>Linked mentions</h3>
          {backlinks.length === 0 && <p className="muted">No backlinks yet.</p>}
          <ul>
            {backlinks.map((note) =>
              note ? (
                <li key={note.id} onContextMenu={(e) => open(e, { kind: 'note', note })}>
                  <button onClick={() => void openFile(note.id)}>{note.title}</button>
                </li>
              ) : null,
            )}
          </ul>
          <h3>Unlinked mentions</h3>
          {unlinked.length === 0 && <p className="muted">No unlinked mentions.</p>}
          <ul>
            {unlinked.map((note) => (
              <li key={note.id} onContextMenu={(e) => open(e, { kind: 'note', note })}>
                <button onClick={() => void openFile(note.id)}>{note.title}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rightPanel === 'outgoing' && (
        <div className="right-body">
          <h3>Outgoing links</h3>
          {outgoing.length === 0 && <p className="muted">No outgoing links in this note.</p>}
          <ul>
            {outgoing.map(({ ref, target }) =>
              target ? (
                <li key={`${target.id}-${ref}`} onContextMenu={(e) => open(e, { kind: 'note', note: target })}>
                  <button onClick={() => void openFile(target.id)}>{target.title}</button>
                </li>
              ) : (
                <li key={`unresolved-${ref}`}>
                  <span className="muted">{ref}</span>
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      {rightPanel === 'outline' && (
        <div className="right-body">
          <h3>Outline</h3>
          {outline.length === 0 && <p className="muted">No headings in this note.</p>}
          <ul className="outline-list">
            {outline.map((item, index) => (
              <li
                key={`${item.line}-${item.text}`}
                style={{ paddingLeft: (item.level - 1) * 12 }}
                onContextMenu={(e) => open(e, { kind: 'heading', text: item.text })}
              >
                <button
                  type="button"
                  onClick={() => jumpToHeading({ index, line: item.line, text: item.text })}
                >
                  {item.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rightPanel === 'tags' && (
        <div className="right-body">
          <h3>Tags</h3>
          {tags.length === 0 && <p className="muted">No tags in this vault.</p>}
          <ul className="tag-list">
            {tags.map(({ tag, count, ids }) => (
              <li key={tag} onContextMenu={(e) => open(e, { kind: 'tag', tag, ids })}>
                <button
                  onClick={() => {
                    setSearchQuery(`#${tag}`)
                    setLeftPanel('search')
                    window.dispatchEvent(new Event('kairos:show-left-sidebar'))
                  }}
                >
                  #{tag}
                  <span>{count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rightPanel === 'properties' && (
        <div className="right-body">
          <h3>This file</h3>
          {fileProperties.length === 0 && <p className="muted">No properties on this file.</p>}
          <ul className="property-list">
            {fileProperties.map(({ key, value }) => (
              <li key={key}>
                <strong>{key}</strong>
                <span>{value}</span>
              </li>
            ))}
          </ul>
          <h3>All properties</h3>
          {vaultProperties.length === 0 && <p className="muted">No properties in this vault.</p>}
          <ul className="tag-list">
            {vaultProperties.map(({ key, count, ids }) => (
              <li key={key}>
                <button
                  onClick={() => {
                    const first = ids[0]
                    if (first) void openFile(first)
                  }}
                >
                  {key}
                  <span>{count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={close}
          items={sidebarMenuItems(menu.data, {
            openFile,
            renameNode,
            deleteNode,
            duplicateFile,
            index,
          })}
        />
      )}
    </aside>
  )
}

function sidebarMenuItems(
  data: SidebarMenu,
  actions: {
    openFile: (id: string) => Promise<void> | void
    renameNode: (id: string, name: string) => Promise<void> | void
    deleteNode: (id: string) => Promise<void> | void
    duplicateFile: (id: string) => Promise<void> | void
    index: ReturnType<typeof useApp>['index']
  },
) {
  if (data.kind === 'note') {
    return noteMenuItems(data.note, actions, {
      open: true,
      rename: true,
      duplicate: true,
      remove: true,
    })
  }
  if (data.kind === 'heading') {
    return compactItems([{ label: 'Copy heading', onClick: () => void copyText(data.text) }])
  }
  return compactItems([
    {
      label: 'Open first note',
      onClick: () => {
        const first = data.ids[0]
        if (first) void actions.openFile(first)
      },
    },
    { label: 'Copy tag', onClick: () => void copyText(`#${data.tag}`) },
  ])
}
