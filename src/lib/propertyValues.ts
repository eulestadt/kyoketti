export function formatPropertyValue(value: unknown): string {
  if (value == null) return ''
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ')
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

export function parsePropertyValue(raw: string, previous: unknown): unknown {
  const trimmed = raw.trim()
  if (typeof previous === 'boolean') {
    const lower = trimmed.toLowerCase()
    return lower === 'true' || lower === 'yes' || lower === '1'
  }
  if (typeof previous === 'number') {
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : raw
  }
  if (Array.isArray(previous)) {
    return trimmed ? trimmed.split(',').map((part) => part.trim()).filter(Boolean) : []
  }
  if (trimmed === 'true' || trimmed === 'false') return trimmed === 'true'
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed)
  if (trimmed.includes(',') && !trimmed.includes(':')) {
    return trimmed.split(',').map((part) => part.trim()).filter(Boolean)
  }
  return raw
}
