import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../hooks/useApp'
import { parseFrontmatter, renderMarkdownToHtml } from '../../lib/markdown'
import { resolveNoteRef } from '../../lib/vaultIndex'
import './PagePreview.css'

type PreviewState = {
  id: string
  x: number
  y: number
}

const HOVER_MS = 400

export function PagePreview() {
  const { index, activeFileId, openFile } = useApp()
  const [preview, setPreview] = useState<PreviewState | null>(null)

  useEffect(() => {
    let timer = 0
    let current: HTMLAnchorElement | null = null

    function hide() {
      window.clearTimeout(timer)
      current = null
      setPreview(null)
    }

    function onOver(e: MouseEvent) {
      const target = e.target
      if (!(target instanceof Element)) return
      const link = target.closest('a.internal-link') as HTMLAnchorElement | null
      if (!link?.dataset.note) return
      if (link === current) return
      current = link
      window.clearTimeout(timer)
      const fromPath = activeFileId ? index.notesById.get(activeFileId)?.path : undefined
      const note = resolveNoteRef(index, link.dataset.note, { fromPath })
      if (!note) {
        setPreview(null)
        return
      }
      const rect = link.getBoundingClientRect()
      timer = window.setTimeout(() => {
        setPreview({
          id: note.id,
          x: Math.min(rect.left, window.innerWidth - 340),
          y: Math.min(rect.bottom + 8, window.innerHeight - 220),
        })
      }, HOVER_MS)
    }

    function onOut(e: MouseEvent) {
      const next = e.relatedTarget
      if (next instanceof Element && (next.closest('a.internal-link') || next.closest('.page-preview'))) return
      hide()
    }

    function onScroll() {
      hide()
    }

    document.addEventListener('mouseover', onOver)
    document.addEventListener('mouseout', onOut)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('mouseout', onOut)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [activeFileId, index])

  const note = preview ? index.notesById.get(preview.id) : undefined
  const html = useMemo(() => {
    if (!note) return ''
    const { body } = parseFrontmatter(note.content)
    const clipped = body.split('\n').slice(0, 40).join('\n')
    return renderMarkdownToHtml(clipped, () => null)
  }, [note])

  if (!preview || !note) return null

  return (
    <div
      className="page-preview"
      style={{ left: Math.max(8, preview.x), top: Math.max(8, preview.y) }}
      onMouseLeave={() => setPreview(null)}
    >
      <button type="button" className="page-preview-title" onClick={() => void openFile(note.id)}>
        {note.title}
      </button>
      <div className="page-preview-body markdown-preview" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
