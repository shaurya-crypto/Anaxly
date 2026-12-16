import type { ProgramEntitlementSummary } from '@/lib/programAccess'
import type { StudyPlanData } from '@/components/dashboard/StudyPlannerCard'

export type CachedDashboardViewId =
  | 'home'
  | 'syllabus'
  | 'schedule'
  | 'practice'
  | 'tools'
  | 'tokens'
  | 'progress'
  | 'leaderboard'
  | 'notifications'
  | 'learn'

export interface DashboardSnapshotPayload {
  user: { id: string; email?: string }
  profile: any
  primaryCurriculum: any | null
  enrolledCurriculums: any[]
  allCurriculums: any[]
  modules: any[]
  progressRecords: any[]
  memories: any[]
  studyPlan: StudyPlanData | null
  entitlement: ProgramEntitlementSummary | null
  savedAt: number
}

const SNAPSHOT_STORAGE_PREFIX = 'anaxly_dash_snap_v1_'
const SNAPSHOT_MAX_AGE_MS = 10 * 60 * 1000

function getMemMap(): Map<string, DashboardSnapshotPayload> {
  const g = globalThis as typeof globalThis & {
    __anaxlyClientDashSnaps?: Map<string, DashboardSnapshotPayload>
  }
  if (!g.__anaxlyClientDashSnaps) {
    g.__anaxlyClientDashSnaps = new Map<string, DashboardSnapshotPayload>()
  }
  return g.__anaxlyClientDashSnaps
}

export function saveDashboardSnapshot(
  payload: Omit<DashboardSnapshotPayload, 'savedAt'>
): void {
  if (typeof window === 'undefined' || !payload?.user?.id) return
  const userId = payload.user.id
  const entry: DashboardSnapshotPayload = {
    ...payload,
    savedAt: Date.now(),
  }
  getMemMap().set(userId, entry)

  // Persist slimmed snapshot in sessionStorage so full reloads or returning from other routes also skip cold blanks
  try {
    const slimEntry: DashboardSnapshotPayload = {
      ...entry,
      modules: (entry.modules || []).map(({ chapter_notes: _cn, ...m }) => m),
      progressRecords: (entry.progressRecords || []).map(({ chapter_notes: _cn, visual_progress: _vp, ...p }) => p),
    }
    window.sessionStorage.setItem(`${SNAPSHOT_STORAGE_PREFIX}${userId}`, JSON.stringify(slimEntry))
  } catch {
    // Quota guard: memory snapshot remains active
  }
}

/**
 * Memory-only peek safe to call during initial client transition render without differing from empty SSR state.
 */
export function peekMemoryDashboardSnapshot(userId?: string | null): DashboardSnapshotPayload | null {
  if (typeof window === 'undefined' || !userId) return null
  const entry = getMemMap().get(userId)
  if (!entry) return null
  if (Date.now() - entry.savedAt > SNAPSHOT_MAX_AGE_MS) {
    getMemMap().delete(userId)
    return null
  }
  return entry
}

export function readSessionDashboardSnapshot(userId?: string | null): DashboardSnapshotPayload | null {
  const mem = peekMemoryDashboardSnapshot(userId)
  if (mem) return mem
  if (typeof window === 'undefined' || !userId || !window.sessionStorage) return null
  try {
    const raw = window.sessionStorage.getItem(`${SNAPSHOT_STORAGE_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DashboardSnapshotPayload
    if (!parsed?.user?.id || Date.now() - Number(parsed.savedAt || 0) > SNAPSHOT_MAX_AGE_MS) {
      window.sessionStorage.removeItem(`${SNAPSHOT_STORAGE_PREFIX}${userId}`)
      return null
    }
    getMemMap().set(userId, parsed)
    return parsed
  } catch {
    return null
  }
}

export function resolveDashboardShellViewFromPath(pathname?: string | null): CachedDashboardViewId | null {
  if (!pathname) return null
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] !== 'dashboard' || !parts[1]) return null
  if (parts.length === 2) return 'home'
  const seg = parts[2]
  if (seg === 'practise') return 'practice'
  if (seg === 'learn') return 'syllabus'
  if (seg === 'history') return 'progress'
  if (
    seg === 'schedule' ||
    seg === 'practice' ||
    seg === 'tools' ||
    seg === 'tokens' ||
    seg === 'progress' ||
    seg === 'leaderboard' ||
    seg === 'notifications' ||
    seg === 'syllabus'
  ) {
    return seg
  }
  return null
}
