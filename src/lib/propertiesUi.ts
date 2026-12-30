export const ADD_FILE_PROPERTY_EVENT = 'kairos:add-file-property'

let propertiesEditors = 0

export function markPropertiesEditorMounted(): () => void {
  propertiesEditors += 1
  return () => {
    propertiesEditors = Math.max(0, propertiesEditors - 1)
  }
}

export function propertiesEditorMounted(): boolean {
  return propertiesEditors > 0
}

/** Ask the in-note properties editor to add a row. Returns false if none is mounted. */
export function requestAddFileProperty(): boolean {
  if (!propertiesEditorMounted() || typeof window === 'undefined') return false
  window.dispatchEvent(new Event(ADD_FILE_PROPERTY_EVENT))
  return true
}
