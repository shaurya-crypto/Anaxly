'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ExamProctoringTelemetry } from '@/lib/parent/parentNotifications'

export interface ProctorEvent {
  type: 'fullscreen_exit' | 'tab_switch' | 'focus_out' | 'extension_detected' | 'clipboard_blocked'
  at: string
  detail: string
}

function calcIntegrityScore(s: {
  tabSwitches: number
  focusLosses: number
  fullscreenExits: number
  extensionDetections: number
  clipboardAttempts: number
}): number {
  const penalty =
    s.tabSwitches * 10 +
    s.focusLosses * 6 +
    s.fullscreenExits * 8 +
    s.extensionDetections * 12 +
    s.clipboardAttempts * 5
  return Math.max(0, Math.min(100, 100 - penalty))
}

export function useExamProctor(opts: {
  active: boolean
  isTimedExam: boolean
  initialSummary?: Partial<ExamProctoringTelemetry> | null
}) {
  const { active, isTimedExam, initialSummary } = opts
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [fullscreenWarningOpen, setFullscreenWarningOpen] = useState(false)
  const [liveToast, setLiveToast] = useState<string | null>(null)
  const [telemetry, setTelemetry] = useState<ExamProctoringTelemetry>(() => ({
    tabSwitches: Number(initialSummary?.tabSwitches ?? 0) || 0,
    focusLosses: Number(initialSummary?.focusLosses ?? 0) || 0,
    fullscreenExits: Number(initialSummary?.fullscreenExits ?? 0) || 0,
    extensionDetections: Number(initialSummary?.extensionDetections ?? 0) || 0,
    clipboardAttempts: Number(initialSummary?.clipboardAttempts ?? 0) || 0,
    integrityScore:
      typeof initialSummary?.integrityScore === 'number' ? initialSummary.integrityScore : 100,
    events: Array.isArray(initialSummary?.events) ? initialSummary!.events : [],
  }))

  const telemetryRef = useRef(telemetry)
  telemetryRef.current = telemetry

  const lastHiddenAtRef = useRef(0)
  const seenExtensionsRef = useRef<Set<string>>(new Set())
  const baseOuterDiffRef = useRef<{ w: number; h: number } | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((msg: string) => {
    setLiveToast(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setLiveToast(null), 4200)
  }, [])

  const recordEvent = useCallback(
    (type: ProctorEvent['type'], detail: string) => {
      setTelemetry((prev) => {
        const nextCounts = {
          tabSwitches: prev.tabSwitches + (type === 'tab_switch' ? 1 : 0),
          focusLosses: prev.focusLosses + (type === 'focus_out' ? 1 : 0),
          fullscreenExits: prev.fullscreenExits + (type === 'fullscreen_exit' ? 1 : 0),
          extensionDetections: prev.extensionDetections + (type === 'extension_detected' ? 1 : 0),
          clipboardAttempts: prev.clipboardAttempts + (type === 'clipboard_blocked' ? 1 : 0),
        }
        const nextEvents = [
          ...(prev.events || []).slice(-39),
          { type, at: new Date().toISOString(), detail },
        ]
        return {
          ...nextCounts,
          integrityScore: calcIntegrityScore(nextCounts),
          events: nextEvents,
        }
      })
      showToast(detail)
    },
    [showToast]
  )

  const enterFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return false
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>
    }
    try {
      if (document.fullscreenElement) {
        setIsFullscreen(true)
        setFullscreenWarningOpen(false)
        return true
      }
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen()
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen()
      } else {
        return false
      }
      setIsFullscreen(true)
      setFullscreenWarningOpen(false)
      return true
    } catch {
      return false
    }
  }, [])

  const exitFullscreen = useCallback(async () => {
    if (typeof document === 'undefined' || !document.fullscreenElement) return
    try {
      await document.exitFullscreen()
    } catch {}
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined' || !active || !isTimedExam) return

    baseOuterDiffRef.current = {
      w: Math.max(0, window.outerWidth - window.innerWidth),
      h: Math.max(0, window.outerHeight - window.innerHeight),
    }
    setIsFullscreen(Boolean(document.fullscreenElement))

    const onFullscreenChange = () => {
      const nowFs = Boolean(document.fullscreenElement)
      setIsFullscreen(nowFs)
      if (!nowFs) {
        setFullscreenWarningOpen(true)
        recordEvent('fullscreen_exit', 'Exited fullscreen mode during active exam')
      } else {
        setFullscreenWarningOpen(false)
      }
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        lastHiddenAtRef.current = Date.now()
        recordEvent('tab_switch', 'Switched browser tab or hid exam window')
      }
    }

    const onWindowBlur = () => {
      // Avoid double-counting when visibilitychange already fired for the same switch
      if (Date.now() - lastHiddenAtRef.current < 650) return
      recordEvent('focus_out', 'Window focus moved outside the exam workspace')
    }

    const onClipboardBlocked = (e: ClipboardEvent) => {
      e.preventDefault()
      recordEvent('clipboard_blocked', `Blocked ${e.type} attempt during exam`)
    }

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault()
      recordEvent('clipboard_blocked', 'Blocked right-click context menu')
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (
        e.key === 'F12' ||
        e.key === 'PrintScreen' ||
        (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        (mod && (key === 'u' || key === 'c' || key === 'v' || key === 'x'))
      ) {
        e.preventDefault()
        recordEvent('clipboard_blocked', `Blocked restricted shortcut (${e.key.toUpperCase()})`)
      }
    }

    // Extension overlay & DevTools resource monitor
    const inspectExtensions = () => {
      try {
        const resEntries = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
        for (const entry of resEntries) {
          const name = entry.name || ''
          if (/^(chrome|moz|safari-web)-extension:\/\//i.test(name)) {
            const origin = name.split('/').slice(0, 3).join('/')
            if (!seenExtensionsRef.current.has(origin)) {
              seenExtensionsRef.current.add(origin)
              recordEvent('extension_detected', `Browser extension script activity detected (${origin})`)
            }
          }
        }
      } catch {}

      try {
        const base = baseOuterDiffRef.current
        if (base) {
          const dw = Math.max(0, window.outerWidth - window.innerWidth) - base.w
          const dh = Math.max(0, window.outerHeight - window.innerHeight) - base.h
          if ((dw > 240 || dh > 240) && !seenExtensionsRef.current.has('docked-inspector')) {
            seenExtensionsRef.current.add('docked-inspector')
            recordEvent('extension_detected', 'Docked inspector or side-panel overlay opened')
          }
        }
      } catch {}
    }

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof HTMLElement)) continue
          if (node.dataset?.anaxlyExam === 'true' || node.closest('[data-anaxly-exam="true"]')) continue
          const idAndClass = `${node.id || ''} ${node.className || ''}`.toLowerCase()
          const hasExtSrc =
            node.querySelector('iframe[src^="chrome-extension:"], iframe[src^="moz-extension:"], script[src^="chrome-extension:"]') !==
            null
          const isKnownOverlay =
            hasExtSrc ||
            /grammarly|chatgpt|monica|sider|quillbot|harpa|merlin|blackbox|chegg|bartleby|brainly|gauth|extension-root/.test(
              idAndClass
            )
          if (isKnownOverlay) {
            const sig = `dom:${idAndClass.slice(0, 40) || node.tagName}`
            if (!seenExtensionsRef.current.has(sig)) {
              seenExtensionsRef.current.add(sig)
              recordEvent('extension_detected', 'Third-party browser extension overlay detected on exam page')
            }
          }
        }
      }
    })

    observer.observe(document.documentElement, { childList: true, subtree: true })
    inspectExtensions()
    const extInterval = setInterval(inspectExtensions, 6000)

    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('blur', onWindowBlur)
    document.addEventListener('copy', onClipboardBlocked)
    document.addEventListener('cut', onClipboardBlocked)
    document.addEventListener('paste', onClipboardBlocked)
    document.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      observer.disconnect()
      clearInterval(extInterval)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('blur', onWindowBlur)
      document.removeEventListener('copy', onClipboardBlocked)
      document.removeEventListener('cut', onClipboardBlocked)
      document.removeEventListener('paste', onClipboardBlocked)
      document.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKeyDown)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [active, isTimedExam, recordEvent])

  const getSummary = useCallback(() => telemetryRef.current, [])

  const totalFlags =
    telemetry.tabSwitches +
    telemetry.focusLosses +
    telemetry.fullscreenExits +
    telemetry.extensionDetections +
    telemetry.clipboardAttempts

  return {
    telemetry,
    totalFlags,
    isFullscreen,
    fullscreenWarningOpen,
    dismissFullscreenWarning: () => setFullscreenWarningOpen(false),
    liveToast,
    enterFullscreen,
    exitFullscreen,
    getSummary,
  }
}
