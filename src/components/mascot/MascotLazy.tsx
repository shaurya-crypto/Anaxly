'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { PREFS_CHANGE_EVENT, readLocalPrefs, type LocalPrefs } from '@/lib/localPrefs'

const Mascot = dynamic(() => import('./Mascot').then((m) => m.Mascot), { ssr: false })

const DASHBOARD_HOME_RE = /^\/dashboard\/[^/]+\/?$/

/** Mounts the mascot strictly on the student Dashboard Home page (never on other pages or study tools). */
export function MascotLazy() {
  const pathname = usePathname()
  const isDashboardHome = Boolean(pathname && DASHBOARD_HOME_RE.test(pathname))
  const [ready, setReady] = useState(false)
  // Settings → Teaching style → "Sobi companion" turns the mascot off app-wide.
  const [enabled, setEnabled] = useState(true)
  useEffect(() => {
    setEnabled(readLocalPrefs().mascot)
    const onChange = (e: Event) => setEnabled(((e as CustomEvent<LocalPrefs>).detail || readLocalPrefs()).mascot)
    const onStorage = () => setEnabled(readLocalPrefs().mascot)
    window.addEventListener(PREFS_CHANGE_EVENT, onChange)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(PREFS_CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  useEffect(() => {
    const w = window as any
    if (!isDashboardHome) {
      w.__mascotQueue = []
      return
    }
    // Queue guidance events until the mascot mounts; it replays them on mount.
    w.__mascotQueue = w.__mascotQueue || []
    const capture = (e: Event) => w.__mascotQueue.push(e)
    window.addEventListener('companion-guide', capture)
    const stopCapture = () => window.removeEventListener('companion-guide', capture)
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => { stopCapture(); setReady(true) }, { timeout: 2000 })
      return () => { stopCapture(); w.cancelIdleCallback?.(id) }
    }
    const t = setTimeout(() => { stopCapture(); setReady(true) }, 600)
    return () => { stopCapture(); clearTimeout(t) }
  }, [isDashboardHome])
  return ready && enabled && isDashboardHome ? <Mascot /> : null
}
