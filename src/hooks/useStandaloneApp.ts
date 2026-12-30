import { useEffect, useState } from 'react'
import { isStandaloneApp } from '../lib/displayMode'

export function useStandaloneApp(): boolean {
  const [installed, setInstalled] = useState(isStandaloneApp)
  useEffect(() => {
    const queries = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(display-mode: window-controls-overlay)'),
      window.matchMedia('(display-mode: minimal-ui)'),
    ]
    const onChange = () => setInstalled(isStandaloneApp())
    for (const query of queries) {
      query.addEventListener('change', onChange)
    }
    onChange()
    return () => {
      for (const query of queries) {
        query.removeEventListener('change', onChange)
      }
    }
  }, [])
  return installed
}
