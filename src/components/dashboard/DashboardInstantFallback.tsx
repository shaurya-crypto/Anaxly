'use client'

import React, { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { StitchDashboardView } from '@/components/dashboard/StitchDashboardView'
import {
  type DashboardSnapshotPayload,
  peekMemoryDashboardSnapshot,
  readSessionDashboardSnapshot,
  resolveDashboardShellViewFromPath,
} from '@/lib/cache/dashboardSnapshotCache'

/**
 * Instant dashboard boundary:
 * - Renders memory-cached or sessionStorage-cached StitchDashboardView immediately
 *   with zero logo splash or "Opening your study desk" blocking screen.
 */
export function DashboardInstantFallback() {
  const pathname = usePathname()
  const parts = (pathname || '').split('/').filter(Boolean)
  const routeUserId = parts[0] === 'dashboard' ? parts[1] : undefined
  const targetView = resolveDashboardShellViewFromPath(pathname)

  const memorySnap = peekMemoryDashboardSnapshot(routeUserId)
  const [sessionSnap, setSessionSnap] = useState<DashboardSnapshotPayload | null>(null)

  useEffect(() => {
    if (memorySnap || !targetView) return
    const cached = readSessionDashboardSnapshot(routeUserId)
    if (cached) setSessionSnap(cached)
  }, [memorySnap, routeUserId, targetView])

  const snap = memorySnap || sessionSnap
  if (snap && targetView) {
    return (
      <StitchDashboardView
        user={snap.user}
        profile={snap.profile}
        primaryCurriculum={snap.primaryCurriculum}
        enrolledCurriculums={snap.enrolledCurriculums}
        allCurriculums={snap.allCurriculums}
        modules={snap.modules}
        progressRecords={snap.progressRecords}
        memories={snap.memories}
        studyPlan={snap.studyPlan}
        entitlement={snap.entitlement}
        view={targetView}
      />
    )
  }

  return (
    <div
      className="relative min-h-[100dvh] w-full bg-canvas text-ink-primary antialiased"
      aria-busy="true"
    >
      <div className="fixed left-0 right-0 top-0 z-50 h-0.5 overflow-hidden bg-border-subtle">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
      </div>
    </div>
  )
}
