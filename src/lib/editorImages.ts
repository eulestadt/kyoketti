import { useCallback } from 'react'
import { useApp } from '../hooks/useApp'
import { findVaultNode, findVaultNodeByPath } from './vaultTree'
import { isImageFileName } from './media'
import type { CreatedFile, VaultNode } from '../types'

export function imageFilesFromDataTransfer(data: DataTransfer | null | undefined): File[] {
  if (!data) return []
  const fromFiles = [...data.files].filter((file) => file.type.startsWith('image/') || isImageFileName(file.name))
  if (fromFiles.length) return fromFiles
  const fromItems: File[] = []
  for (const item of data.items) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
    const file = item.getAsFile()
    if (file) fromItems.push(file)
  }
  return fromItems
}

/** True when the clipboard is an image (or images) without a text payload. */
export function isImageOnlyTransfer(data: DataTransfer | null | undefined): boolean {
  if (!data) return false
  if (!imageFilesFromDataTransfer(data).length) return false
  return !data.getData('text/plain').trim()
}

export function wikiImageEmbed(name: string): string {
  const file = name.trim().split('/').pop() || name.trim()
  return `![[${file}]]`
}

export async function hydrateVaultImages(
  root: HTMLElement,
  tree: VaultNode | null,
  readFileBlob: (id: string) => Promise<Blob>,
): Promise<() => void> {
  const urls: string[] = []
  const imgs = [...root.querySelectorAll('img')]
  await Promise.all(
    imgs.map(async (img) => {
      const ref = (img.getAttribute('data-vault-src') || img.getAttribute('src') || '').trim()
      if (!ref || /^(https?:|data:|blob:|#)/i.test(ref)) return
      const node = findVaultNodeByPath(tree, ref)
      if (!node || node.isFolder) return
      try {
        const blob = await readFileBlob(node.id)
        const url = URL.createObjectURL(blob)
        urls.push(url)
        img.setAttribute('data-vault-src', node.path || node.name)
        img.alt = img.alt || node.name
        img.src = url
      } catch {
        /* missing binary */
      }
    }),
  )
  return () => {
    for (const url of urls) URL.revokeObjectURL(url)
  }
}

export function useInsertVaultImages() {
  const { createAttachment, tree, vault, activeFileId, noteFollow } = useApp()

  return useCallback(
    async (files: File[]): Promise<CreatedFile[]> => {
      if (noteFollow || !files.length) return []
      const parentId = findVaultNode(tree, activeFileId ?? '')?.parentId ?? vault?.folderId
      if (!parentId) return []
      const created: CreatedFile[] = []
      for (const file of files) {
        created.push(await createAttachment(parentId, file.name, file))
      }
      return created
    },
    [activeFileId, createAttachment, noteFollow, tree, vault?.folderId],
  )
}
