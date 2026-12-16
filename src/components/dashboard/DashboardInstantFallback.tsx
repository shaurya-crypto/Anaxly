'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { AnaxlyLogoMark } from '@/components/brand/AnaxlyLogoMark'
import { StitchDashboardView } from '@/components/dashboard/StitchDashboardView'
import {
  peekMemoryDashboardSnapshot,
  resolveDashboardShellViewFromPath,
} from '@/lib/cache/dashboardSnapshotCache'

/**
 * Zero-skeleton loading boundary:
 * - On dashboard view switches / returns from tools or settings in an active session,
 *   renders the cached StitchDashboardView immediately in 0 ms without flashing grey skeleton boxes.
 * - On an uncached cold visit, shows a quiet top progress hairline and minimal desk shell.
 */
export function DashboardInstantFallback() {
  const pathname = usePathname()
  const parts = (pathname || '').split('/').filter(Boolean)
  const routeUserId = parts[0] === 'dashboard' ? parts[1] : undefined
  const targetView = resolveDashboardShellViewFromPath(pathname)

  const memorySnap = peekMemoryDashboardSnapshot(routeUserId)
  if (memorySnap && targetView) {
    return (
      <StitchDashboardView
        user={memorySnap.user}
        profile={memorySnap.profile}
        primaryCurriculum={memorySnap.primaryCurriculum}
        enrolledCurriculums={memorySnap.enrolledCurriculums}
        allCurriculums={memorySnap.allCurriculums}
        modules={memorySnap.modules}
        progressRecords={memorySnap.progressRecords}
        memories={memorySnap.memories}
        studyPlan={memorySnap.studyPlan}
        entitlement={memorySnap.entitlement}
        view={targetView}
      />
    )
  }

  return (
    <div
      className="relative flex min-h-[100dvh] w-full flex-col bg-canvas text-ink-primary antialiased"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="fixed left-0 right-0 top-0 z-50 h-0.5 overflow-hidden bg-border-subtle">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
      </div>
      <div className="m-auto flex flex-col items-center gap-3 px-6 py-12 text-center">
        <AnaxlyLogoMark className="h-10 w-10" />
        <p className="font-editorial text-lg text-ink-primary">Opening your study desk</p>
      </div>
    </div>
  )
}
