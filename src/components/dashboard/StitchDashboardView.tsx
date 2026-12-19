'use client'

import React, { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useRouter, usePathname } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { STUDY_TOOLS_CATALOG, getToolHref } from '@/lib/tools/toolsCatalog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { signOutAction, updatePreferencesAction, enrollCurriculumAction } from '@/app/dashboard/actions'
import { triggerCompanionGuidance } from '@/components/mascot/companionEvents'
import { StudyPlanData } from './StudyPlannerCard'
import { HomeExtras } from './HomeExtras'
import { pyqCacheStore } from '@/lib/cache/dataCache'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'
import { saveDashboardSnapshot } from '@/lib/cache/dashboardSnapshotCache'
import { VOICE_OPTIONS } from '@/lib/voiceAndLanguageConfig'
import { isSeniorSecondaryClass, inferStreamFromSubjects } from '@/lib/streams'
import { DashboardNav, NavItem } from './DashboardNav'
import { UserMenu } from './UserMenu'
import { AnaxlyLogoMark } from '@/components/brand/AnaxlyLogoMark'
import { DashCard, StatTile, SectionHeader } from './primitives'
import { TokenBalancePill } from './tokens/TokenBalancePill'
import {
  evaluateCrashDayUnlock,
  formatShortISTDate,
  evaluateModuleClassAccess,
  getCurriculumCourseMode,
  hasUnlimitedCurriculumAccess,
  isCurriculumExplicitlyUnlocked,
  isMainCourseLaunched,
  ProgramEntitlementSummary,
  todayIST,
} from '@/lib/programAccess'
import {
  getInitialScheduleSnapshot,
  hydrateAndReconcileSchedule,
  subscribeSchedule,
} from '@/lib/schedule/scheduleStore'
import {
  defaultCrashCourseSelectedDate,
  ensureCrashCourseInSchedule,
  getCrashCourseDayByDate,
} from '@/lib/schedule/crashCourseSchedule'
import { FocusPointsPill } from '@/components/dashboard/focus/FocusPointsPill'
import { RecoveryQuestCard } from '@/components/dashboard/focus/RecoveryQuestCard'
import { StreakRewardsCard } from '@/components/dashboard/focus/StreakRewardsCard'
import { getSubjectTone } from '@/lib/scholasticTones'
import { Coins, Mail, MessageSquareQuote, TrendingDown } from 'lucide-react'
import type { NotificationsSummary } from '@/lib/notifications/notificationTypes'

const ScheduleView = dynamic(() => import('./schedule/ScheduleView').then((m) => m.ScheduleView), { ssr: false })
const ToolsHubView = dynamic(() => import('./tools/ToolsHubView').then((m) => m.ToolsHubView), { ssr: false })
const CrashCoursePracticeView = dynamic(
  () => import('./practice/CrashCoursePracticeView').then((m) => m.CrashCoursePracticeView),
  { ssr: false }
)
const TokenStoreView = dynamic(() => import('./tokens/TokenStoreView').then((m) => m.TokenStoreView), { ssr: false })
const LeaderboardView = dynamic(
  () => import('@/components/dashboard/focus/LeaderboardView').then((m) => m.LeaderboardView),
  { ssr: false }
)
const NotificationsView = dynamic(
  () => import('@/components/dashboard/notifications/NotificationsView').then((m) => m.NotificationsView),
  { ssr: false }
)
const DailyActivityChart = dynamic(
  () => import('./DailyActivityChart').then((m) => m.DailyActivityChart),
  { ssr: false }
)
const MasteryQuizModal = dynamic(
  () => import('@/components/quiz/MasteryQuizModal').then((m) => m.MasteryQuizModal),
  { ssr: false }
)
import {
  calculateStudentProgress,
  getCachedStudentProgress,
  setCachedStudentProgress,
  getCachedBoardNotes,
  StudentProgressSummary,
} from '@/lib/studentProgressService'

interface Module {
  id: string
  curriculum_id: string
  order_index: number
  title: string
  description?: string | null
  ai_system_prompt_context?: string | null
  key_concepts?: string[] | null
  success_criteria?: string | null
  estimated_minutes?: number | null
  subtopics?: string[] | Array<{ title?: string; duration?: string; key_formula?: string }> | null
  board?: string | null
  class_level?: string | null
  chapter_notes?: string | null
}

interface ProgressRecord {
  id: string
  syllabus_module_id: string
  user_id: string
  status: 'not_started' | 'in_progress' | 'completed' | 'needs_review'
  score?: number | null
  started_at?: string | null
  completed_at?: string | null
  chapter_notes?: string | null
  visual_progress?: any
}

interface Curriculum {
  id: string
  title: string
  description?: string | null
  category?: string | null
  difficulty_level?: string | null
  estimated_duration_minutes?: number | null
  is_published?: boolean
  class_level?: string | null
  board?: string | null
  order_index?: number | null
}

interface MemoryItem {
  id: string
  content?: string
  memory_text?: string
  importance_score?: number | null
  created_at: string
}

interface Profile {
  id: string
  full_name?: string | null
  avatar_url?: string | null
  current_streak?: number | null
  longest_streak?: number | null
  total_classes_taken?: number | null
  total_learning_minutes?: number | null
  learning_style?: string | null
  preferred_pacing?: string | null
  preferred_teacher_voice?: string | null
  weak_subjects?: string[] | null
  strong_subjects?: string[] | null
  learning_level?: string | null
  class_level?: string | null
  stream?: string | null
  last_class_date?: string | null
  completed_chapters_count?: number | null
  token_balance?: number | null
  focus_points?: number | null
  limit_type?: string | null
  max_requests?: number | null
}

interface StitchDashboardViewProps {
  user: {
    id: string
    email?: string
  }
  profile: Profile
  primaryCurriculum: Curriculum | null
  enrolledCurriculums: Curriculum[]
  allCurriculums?: Curriculum[]
  modules: Module[]
  progressRecords: ProgressRecord[]
  memories: MemoryItem[]
  studyPlan?: StudyPlanData | null
  entitlement?: ProgramEntitlementSummary | null
  view?: DashboardViewId
}

export type DashboardViewId =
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

const VIEW_META: Record<DashboardViewId, { title: string; subtitle: string }> = {
  home: { title: '', subtitle: '' },
  syllabus: { title: 'Syllabus', subtitle: '' },
  schedule: { title: 'Schedule', subtitle: '' },
  practice: { title: 'Practice', subtitle: '' },
  tools: { title: 'Tools', subtitle: '' },
  tokens: { title: 'Study Tokens', subtitle: '' },
  progress: { title: 'Progress', subtitle: '' },
  leaderboard: { title: 'Leaderboard', subtitle: '' },
  notifications: { title: 'Notifications', subtitle: '' },
  learn: { title: 'Syllabus', subtitle: '' },
}

export function StitchDashboardView({
  user,
  profile,
  primaryCurriculum,
  enrolledCurriculums = [],
  allCurriculums = [],
  modules = [],
  progressRecords = [],
  memories = [],
  studyPlan = null,
  entitlement = null,
  view: initialView = 'home',
}: StitchDashboardViewProps) {
  const router = useRouter()
  const pathname = usePathname()

  const normalizeCrashView = (v: string | undefined): DashboardViewId | null => {
    if (!v) return null
    if (v === 'practise') return 'practice'
    if (v === 'learn') return 'syllabus'
    if (v === 'history') return 'progress'
    if (v in VIEW_META) return v as DashboardViewId
    return null
  }

  const resolveViewFromPath = (p: string | null | undefined, fallback: DashboardViewId): DashboardViewId => {
    const safeFallback = normalizeCrashView(fallback) || 'home'
    if (!p) return safeFallback
    const seg = p.split('/')[3]
    const resolved = normalizeCrashView(seg)
    if (resolved) return resolved
    if (p.split('/').length <= 3) return 'home'
    return safeFallback
  }

  // Instant 0ms view state synced with URL history (pushState + popstate) without server round-trips.
  const [clientView, setClientView] = useState<DashboardViewId>(() => resolveViewFromPath(pathname, initialView))
  useEffect(() => {
    setClientView(resolveViewFromPath(pathname, initialView))
  }, [pathname, initialView])
  useEffect(() => {
    const onPopState = () => {
      setClientView(resolveViewFromPath(window.location.pathname, initialView))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [initialView])

  useEffect(() => {
    saveDashboardSnapshot({
      user,
      profile,
      primaryCurriculum,
      enrolledCurriculums,
      allCurriculums,
      modules,
      progressRecords,
      memories,
      studyPlan,
      entitlement,
    })
  }, [
    user,
    profile,
    primaryCurriculum,
    enrolledCurriculums,
    allCurriculums,
    modules,
    progressRecords,
    memories,
    studyPlan,
    entitlement,
  ])

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) return
    const prefetchAll = () => {
      const routes = [
        `/dashboard/${user.id}/settings`,
        `/dashboard/${user.id}/tools`,
        `/dashboard/${user.id}/tool/practice-paper`,
        `/dashboard/${user.id}/tool/flashcards`,
        `/dashboard/${user.id}/tool/quick-practice-cards`,
      ]
      for (const r of routes) {
        try { router.prefetch(r) } catch {}
      }
      // Pre-warm notifications & leaderboard caches silently so tab switches render instantly
      void fetchClientCached<any>({
        key: `leaderboard:${user.id}:weekly`,
        url: '/api/focus/leaderboard?mode=weekly',
        ttlMs: 45_000,
        validate: (j) => Boolean(j?.ok),
      })
    }
    const w = window as any
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(prefetchAll, { timeout: 1800 })
      return () => w.cancelIdleCallback?.(id)
    }
    const t = setTimeout(prefetchAll, 350)
    return () => clearTimeout(t)
  }, [router, user.id])

  const view: DashboardViewId = clientView
  const activeNav = view
  const prefersReducedMotion = useReducedMotion()
  const [toolsExpanded, setToolsExpanded] = useState(view === 'tools')
  const goToView = (v: DashboardViewId, query = '') => {
    if (v === 'tools') setToolsExpanded(true)
    setClientView(v)
    window.history.pushState(null, '', `/dashboard/${user.id}${v === 'home' ? '' : `/${v}`}${query}`)
    window.scrollTo({ top: 0 })
  }
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [notifBadge, setNotifBadge] = useState<{ unreadCount: number; hasFocusDrop: boolean }>({
    unreadCount: 0,
    hasFocusDrop: false,
  })
  const [notifSummary, setNotifSummary] = useState<NotificationsSummary | null>(null)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [notesDialogOpen, setNotesDialogOpen] = useState(false)
  const [coursesDialogOpen, setCoursesDialogOpen] = useState(false)
  const [quizModalOpen, setQuizModalOpen] = useState(false)
  const [syllabusModalOpen, setSyllabusModalOpen] = useState(false)
  const [historyFilter, setHistoryFilter] = useState<'all' | 'completed' | 'in_progress'>('all')
  const [selectedSyllabusCurriculumId, setSelectedSyllabusCurriculumId] = useState<string | null>(null)
  const [selectedSyllabusCategory, setSelectedSyllabusCategory] = useState<string | null>(null)

  // Discipline chips derived from actual enrolled curriculums (or all published)
  const availableDisciplines = enrolledCurriculums.length > 0 
    ? enrolledCurriculums.map((c) => c.title)
    : allCurriculums.length > 0
    ? allCurriculums.map((c) => c.title)
    : ['General Studies']

  const [selectedDiscipline, setSelectedDiscipline] = useState(availableDisciplines[0] || 'General Studies')

  // Preferences form state
  const [selectedVoice, setSelectedVoice] = useState(profile.preferred_teacher_voice || 'Sola')
  const [selectedStyle, setSelectedStyle] = useState(profile.learning_style || 'socratic')
  const [selectedPacing, setSelectedPacing] = useState(profile.preferred_pacing || 'standard')
  const [selectedClass, setSelectedClass] = useState(
    entitlement?.lockedClassLevel || profile.class_level || 'Class 9'
  )
  const [savingPrefs, setSavingPrefs] = useState(false)

  // Student Identity: Strictly from DB, no fake constants
  const studentName = profile.full_name || user.email?.split('@')[0] || 'Student'
  const studentAvatar = profile.avatar_url || null
  const studentTrack = profile.class_level || (profile.learning_level 
    ? `${profile.learning_level.charAt(0).toUpperCase() + profile.learning_level.slice(1)} Track`
    : 'Student')

  // Dynamic Date
  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date())

  // Quick dates for 14-day chart
  const now = new Date()
  // const date7DaysAgo = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000))
  // const date14DaysAgo = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000))
  // const todayShort = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(now)

  // Live Progress Map
  const progressMap = new Map<string, ProgressRecord>()
  progressRecords.forEach((p) => progressMap.set(p.syllabus_module_id, p))

  const handleModuleClick = (_e: React.MouseEvent, _targetModId?: string) => {}

  // Helper to reliably check module completion (respects status === 'completed' or completed_at != null)
  const isModuleComplete = (modId: string) => {
    const p = progressMap.get(modId)
    return p?.status === 'completed' || !!p?.completed_at
  }

  const isModuleInProgress = (modId: string) => {
    const p = progressMap.get(modId)
    return p?.status === 'in_progress' && !p?.completed_at
  }

  const hasUnlimitedAccess = hasUnlimitedCurriculumAccess(entitlement, profile)
  const mainLaunched = isMainCourseLaunched() || hasUnlimitedAccess
  const hasExplicitChapterUnlocks = Boolean(entitlement?.unlockedCurriculumIds?.length)
  const canOpenSyllabus = mainLaunched || hasExplicitChapterUnlocks

  // Universe of curriculums available to the student (deduplicated by id)
  const allAvailableCurriculums = useMemo(() => {
    const map = new Map<string, Curriculum>()
    allCurriculums.forEach((c) => map.set(c.id, c))
    enrolledCurriculums.forEach((c) => map.set(c.id, c))
    return Array.from(map.values()).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
  }, [allCurriculums, enrolledCurriculums])

  const crashCourseCurriculums = useMemo(
    () => allAvailableCurriculums.filter((c) => getCurriculumCourseMode(c) === 'crash_course'),
    [allAvailableCurriculums]
  )

  const mainSyllabusCurriculums = useMemo(() => {
    const onlyMain = allAvailableCurriculums.filter((c) => getCurriculumCourseMode(c) === 'full_syllabus')
    return onlyMain.length > 0 ? onlyMain : allAvailableCurriculums
  }, [allAvailableCurriculums])

  const crashScheduleCandidates = useMemo(() => {
    const doneSet = new Set(
      progressRecords.filter((p) => p.status === 'completed' || !!p.completed_at).map((p) => p.syllabus_module_id)
    )
    return crashCourseCurriculums.flatMap((c) =>
      modules
        .filter((m) => m.curriculum_id === c.id)
        .sort((a, b) => a.order_index - b.order_index)
        .map((m) => ({
          moduleId: m.id,
          curriculumId: c.id,
          title: m.title,
          category: c.category || '',
          subject: `${c.category || ''} ${c.title || ''}`.trim(),
          chapterTitle: c.title,
          orderIndex: m.order_index,
          completed: doneSet.has(m.id),
          courseMode: getCurriculumCourseMode(c, m),
        }))
    )
  }, [crashCourseCurriculums, modules, progressRecords])

  const isCoursePlayable = (curr: Curriculum | null | undefined) =>
    Boolean(
      curr &&
        (mainLaunched ||
          getCurriculumCourseMode(curr) === 'crash_course' ||
          isCurriculumExplicitlyUnlocked(entitlement, curr.id))
    )

  const activeCourse = (() => {
    if (isCoursePlayable(primaryCurriculum)) {
      const pMods = modules.filter((m) => m.curriculum_id === primaryCurriculum!.id)
      const allDone = pMods.length > 0 && pMods.every((m) => isModuleComplete(m.id))
      if (!allDone) return primaryCurriculum
    }
    for (const curr of enrolledCurriculums.filter(isCoursePlayable)) {
      const cMods = modules.filter((m) => m.curriculum_id === curr.id)
      const allDone = cMods.length > 0 && cMods.every((m) => isModuleComplete(m.id))
      if (!allDone) return curr
    }
    for (const curr of allAvailableCurriculums.filter(isCoursePlayable)) {
      const cMods = modules.filter((m) => m.curriculum_id === curr.id)
      const allDone = cMods.length > 0 && cMods.every((m) => isModuleComplete(m.id))
      if (!allDone && cMods.length > 0) return curr
    }
    return allAvailableCurriculums.find(isCoursePlayable) || null
  })()

  const activeCourseModules = activeCourse
    ? modules.filter((m) => m.curriculum_id === activeCourse.id).sort((a, b) => a.order_index - b.order_index)
    : []

  const playableCourseModules = activeCourseModules.filter((m) =>
    evaluateModuleClassAccess({
      module: m,
      curriculum: activeCourse,
      entitlement,
      crashCandidates: crashScheduleCandidates,
      studentClassLevel: entitlement?.lockedClassLevel || profile.class_level,
      mainLaunchedOverride: mainLaunched,
    }).allowed
  )

  const inProgressModule = playableCourseModules.find((m) => isModuleInProgress(m.id))
  const nextUncompletedModule = playableCourseModules.find(
    (m) => !isModuleComplete(m.id) && !isModuleInProgress(m.id)
  )

  const activeModule =
    inProgressModule ||
    nextUncompletedModule ||
    playableCourseModules[playableCourseModules.length - 1] ||
    null

  const activeModuleIndex = activeModule ? activeCourseModules.findIndex((m) => m.id === activeModule.id) + 1 : 0
  const activeModuleTotal = activeCourseModules.length

  // Distinct subjects / disciplines shown in Syllabus tab
  const syllabusSubjects = Array.from(
    new Set(mainSyllabusCurriculums.map((c) => c.category || 'General').filter(Boolean))
  )

  // Chapter PYQs State
  const defaultChapterId = activeCourse?.id || (allCurriculums.length > 0 ? allCurriculums[0].id : null)
  const [selectedPyqChapterId, setSelectedPyqChapterId] = useState<string | null>(defaultChapterId)
  const [chapterPyqsData, setChapterPyqsData] = useState<any | null>(null)
  const [isLoadingPyqs, setIsLoadingPyqs] = useState(false)
  const [pyqMarkFilter, setPyqMarkFilter] = useState<'all' | '1' | '2' | '3' | '5'>('all')

  // Defer PYQ fetch strictly until `practice` view is active and serve repeat hits from client cache in 0ms
  useEffect(() => {
    if (view !== 'practice' || !selectedPyqChapterId) return
    const cacheKey = `client_pyq_${selectedPyqChapterId}`
    const cached = pyqCacheStore.peekStale<any>(cacheKey)
    if (cached) {
      setChapterPyqsData(cached.data)
      if (!cached.isStale) {
        setIsLoadingPyqs(false)
        return
      }
    } else {
      setIsLoadingPyqs(true)
    }

    let isCancelled = false
    fetch(`/api/curriculum/pyq?curriculumId=${selectedPyqChapterId}`)
      .then((res) => res.json())
      .then((json) => {
        if (!isCancelled) {
          const first = json.success && Array.isArray(json.pyqs) && json.pyqs.length > 0 ? json.pyqs[0] : null
          pyqCacheStore.set(cacheKey, first)
          setChapterPyqsData(first)
        }
      })
      .catch((err) => {
        console.error('Failed to load dashboard PYQs:', err)
        if (!isCancelled && !cached) setChapterPyqsData(null)
      })
      .finally(() => {
        if (!isCancelled) setIsLoadingPyqs(false)
      })
    return () => {
      isCancelled = true
    }
  }, [view, selectedPyqChapterId])

  // Sync header notification bell badge with live feed + read state
  useEffect(() => {
    let cancelled = false
    const applyFeed = (j: any) => {
      if (cancelled || !j?.ok || !Array.isArray(j.items)) return
      let readSet = new Set<string>()
      try {
        const raw = window.localStorage.getItem(`anaxly_notif_read_${user.id}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) readSet = new Set(parsed.map(String))
        }
      } catch {}
      const unread = j.items.filter((it: any) => !readSet.has(it.id))
      setNotifBadge({
        unreadCount: unread.length,
        hasFocusDrop: unread.some((it: any) => it.category === 'focus_drop'),
      })
      if (j.summary) setNotifSummary(j.summary)
    }

    const syncFromFeed = () => {
      const cached = peekClientCache<any>(`notif:${user.id}`)
      if (cached) applyFeed(cached)
      void fetchClientCached<any>({
        key: `notif:${user.id}`,
        url: '/api/notifications',
        ttlMs: 45_000,
        validate: (j) => Boolean(j?.ok && Array.isArray(j.items)),
        onFresh: applyFeed,
      }).then((j) => {
        if (j) applyFeed(j)
      })
    }
    if (initialView !== 'notifications') {
      syncFromFeed()
    }
    const onNotifSync = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        unreadCount?: number
        hasFocusDrop?: boolean
        summary?: NotificationsSummary | null
      }>).detail
      if (typeof detail?.unreadCount === 'number') {
        setNotifBadge({
          unreadCount: detail.unreadCount,
          hasFocusDrop: Boolean(detail.hasFocusDrop),
        })
      }
      if (detail?.summary) {
        setNotifSummary(detail.summary)
      }
    }
    window.addEventListener('anaxly:notifications-updated', onNotifSync)
    window.addEventListener('anaxly:page-refresh', syncFromFeed)
    return () => {
      cancelled = true
      window.removeEventListener('anaxly:notifications-updated', onNotifSync)
      window.removeEventListener('anaxly:page-refresh', syncFromFeed)
    }
  }, [user.id])

  // Prefetch hot classroom and settings routes during browser idle time for instant navigation
  useEffect(() => {
    const runPrefetch = () => {
      try {
        if (activeModule?.id) {
          router.prefetch(`/dashboard/${user.id}/class/${activeModule.id}`)
        }
        router.prefetch(`/dashboard/${user.id}/settings`)
      } catch {}
    }
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = (window as any).requestIdleCallback(runPrefetch, { timeout: 1500 })
      return () => (window as any).cancelIdleCallback?.(id)
    }
    const timer = setTimeout(runPrefetch, 600)
    return () => clearTimeout(timer)
  }, [router, user.id, activeModule?.id])

  // Stable memoized chapter list for ScheduleView & Practice (uses ALL available playable curriculums so
  // un-enrolled chapters like Ch 8–14 never fall back onto wrong enrolled chapters)
  const scheduleChapters = useMemo(() => {
    const sourceCurriculums = allAvailableCurriculums.filter(
      (c) =>
        mainLaunched ||
        getCurriculumCourseMode(c) === 'crash_course' ||
        isCurriculumExplicitlyUnlocked(entitlement, c.id)
    )
    const doneSet = new Set(
      progressRecords.filter((p) => p.status === 'completed' || !!p.completed_at).map((p) => p.syllabus_module_id)
    )
    return sourceCurriculums.flatMap((c) =>
      modules
        .filter((m) => m.curriculum_id === c.id)
        .sort((a, b) => a.order_index - b.order_index)
        .map((m) => ({
          moduleId: m.id,
          curriculumId: c.id,
          title: m.title,
          category: c.category || '',
          subject: c.title,
          chapterTitle: c.title,
          orderIndex: m.order_index,
          completed: doneSet.has(m.id),
          courseMode: getCurriculumCourseMode(c, m),
        }))
    )
  }, [allAvailableCurriculums, modules, progressRecords, mainLaunched])

  // Current active subject in syllabus view
  const activeSyllabusCategory =
    selectedSyllabusCategory ||
    syllabusSubjects[0] ||
    activeCourse?.category ||
    'General'

  // Chapters in the active subject
  const currentSubjectChapters = mainSyllabusCurriculums
    .filter((c) => (c.category || 'General') === activeSyllabusCategory)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))

  // Current active chapter in syllabus view
  const activeSyllabusChapter =
    (selectedSyllabusCurriculumId
      ? currentSubjectChapters.find((c) => c.id === selectedSyllabusCurriculumId)
      : null) ||
    currentSubjectChapters[0] ||
    mainSyllabusCurriculums[0] ||
    null

  // Divided capsules for the active chapter
  const activeChapterCapsules = activeSyllabusChapter
    ? modules
        .filter((m) => m.curriculum_id === activeSyllabusChapter.id)
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    : []

  // Calculations for Active Course
  const activeCompletedCount = activeCourseModules.filter((m) => isModuleComplete(m.id)).length
  const isAllCourseCompleted = activeCourseModules.length > 0 && activeCompletedCount === activeCourseModules.length
  const activePercentComplete = activeCourseModules.length > 0 
    ? Math.round((activeCompletedCount / activeCourseModules.length) * 100) 
    : 0

  // Overall Stats across all courses: strictly live DB numbers
  const totalCompletedModules = progressRecords.filter((p) => p.status === 'completed' || !!p.completed_at).length
  const overallPercentComplete = modules.length > 0
    ? Math.round((totalCompletedModules / modules.length) * 100)
    : 0

  const studyHours = profile.total_learning_minutes && profile.total_learning_minutes > 0
    ? (profile.total_learning_minutes / 60).toFixed(1)
    : '0'

  const currentStreak = profile.current_streak || 0
  const totalMasteryLessons = profile.total_classes_taken ?? totalCompletedModules ?? 0

  // Check client-side cache first to guarantee 0ms instant display without DB read wait
  const cachedProgressRef = React.useRef<StudentProgressSummary | null>(getCachedStudentProgress(user.id))

  // Calculate completed chapters and progress metrics with client caching
  const studentProgress = useMemo(() => {
    return calculateStudentProgress({
      userId: user.id,
      curriculums: allAvailableCurriculums,
      modules,
      progressRecords,
    })
  }, [user.id, allAvailableCurriculums, modules, progressRecords])

  // Persist to client cache without triggering re-render (write-only)
  useEffect(() => {
    setCachedStudentProgress(user.id, studentProgress)
    cachedProgressRef.current = studentProgress
  }, [user.id, studentProgress])

  const effectiveProgress = studentProgress

  const completedChaptersCount = Math.max(
    effectiveProgress.completedChaptersCount,
    studentProgress.completedChaptersCount,
    typeof profile.completed_chapters_count === 'number' ? profile.completed_chapters_count : 0
  )

  const totalChaptersCount = effectiveProgress.totalChaptersCount || studentProgress.totalChaptersCount || allAvailableCurriculums.length

  // Weekly Cadence (Mon = 0, Sun = 6)
  const currentDayIndex = (new Date().getDay() + 6) % 7
  const weekDays = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

  // Auto-guide companion to primary resume action on dashboard mount (strictly zero emojis)
  useEffect(() => {
    if (view !== 'home') return
    const timer = setTimeout(() => {
      if (activeCourse && activeModule) {
        const actionLabel = isModuleInProgress(activeModule.id) ? 'resume' : 'start'
        triggerCompanionGuidance({
          targetElementId: 'primary-resume-btn',
          expression: 'attentive-left',
          animation: 'listening',
          message: `Ready, ${studentName}? Let's ${actionLabel} "${activeModule.title}"! Tap here to begin our live session.`,
        })
      } else {
        triggerCompanionGuidance({
          targetElementId: 'browse-curriculums-btn',
          expression: 'curious-left',
          animation: 'listening',
          message: `Welcome, ${studentName}! Tap here to start or resume your class with your AI tutor.`,
        })
      }
    }, 1000)

    return () => clearTimeout(timer)
  }, [view, activeCourse?.id, activeModule?.id, studentName])

  // Pre-calculate enrolled subject card stats from real database records
  const subjectCards = enrolledCurriculums.map((curr, idx) => {
    const cModules = modules.filter((m) => m.curriculum_id === curr.id).sort((a, b) => a.order_index - b.order_index)
    const cCompleted = cModules.filter((m) => isModuleComplete(m.id)).length
    const cTotal = cModules.length
    const cPercent = cTotal > 0 ? Math.round((cCompleted / cTotal) * 100) : 0

    const inProgModule = cModules.find((m) => isModuleInProgress(m.id))
    const nextMod = inProgModule || cModules.find((m) => !isModuleComplete(m.id)) || cModules[0]

    const tone = getSubjectTone(`${curr.category || ''} ${curr.title || ''}`)
    let iconName = 'biotech'
    let statusLabel = cPercent === 100 ? 'Done' : cPercent > 0 ? `${cPercent}%` : ''
    let statusColor = cPercent > 0 ? tone.ink : 'text-ink-muted'
    const progressBg = tone.bar
    let unitLabel = nextMod ? `Unit ${nextMod.order_index}: ${nextMod.title.split(':')[0]}` : (curr.category || 'Academic Track')

    const catLower = `${curr.category || ''} ${curr.title || ''}`.toLowerCase()
    if (catLower.includes('chem')) {
      iconName = 'science'
    } else if (catLower.includes('phys')) {
      iconName = 'bolt'
    } else if (catLower.includes('calc') || catLower.includes('math')) {
      iconName = 'functions'
    } else if (catLower.includes('bio')) {
      iconName = 'eco'
    } else if (catLower.includes('account')) {
      iconName = 'receipt_long'
    } else if (catLower.includes('business')) {
      iconName = 'business_center'
    } else if (catLower.includes('econom')) {
      iconName = 'trending_up'
    }

    return {
      curriculum: curr,
      tone,
      iconName,
      statusLabel,
      statusColor,
      progressBg,
      completedCount: cCompleted,
      totalCount: cTotal,
      percent: cPercent,
      activeTopicTitle: nextMod ? nextMod.title : 'Overview & Fundamentals',
      nextModuleId: nextMod ? nextMod.id : null,
      unitLabel,
    }
  })

  // Handlers
  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingPrefs(true)
    const formData = new FormData()
    formData.append('learning_style', selectedStyle)
    formData.append('preferred_pacing', selectedPacing)
    formData.append('preferred_teacher_voice', selectedVoice)
    formData.append('class_level', selectedClass)
    await updatePreferencesAction(formData)
    setSavingPrefs(false)
    setPreferencesOpen(false)
  }

  // Navigation config shared by the desktop sidebar and the mobile drawer
  const openSyllabus = (curriculumId?: string | null) => {
    const c = curriculumId ? allCurriculums.find((x) => x.id === curriculumId) || enrolledCurriculums.find((x) => x.id === curriculumId) : null
    if (c) {
      setSelectedSyllabusCategory(c.category || 'General')
      setSelectedSyllabusCurriculumId(c.id)
    }
    goToView('syllabus', curriculumId ? `?curriculum=${curriculumId}` : '')
  }
  useEffect(() => {
    if (view !== 'syllabus') return
    const cid = new URLSearchParams(window.location.search).get('curriculum')
    const c = cid ? allCurriculums.find((x) => x.id === cid) : null
    if (c) {
      setSelectedSyllabusCategory(c.category || 'General')
      setSelectedSyllabusCurriculumId(c.id)
    }
  }, [view, allCurriculums])
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth' })
  }
  // Today's Crash Course Day Progress (Hero Card ring + live sync with Today's plan)
  const effectiveClassLevel = entitlement?.lockedClassLevel || profile.class_level || 'Class 9'
  const effectiveStream =
    profile.stream ||
    (isSeniorSecondaryClass(effectiveClassLevel) ? inferStreamFromSubjects(profile.strong_subjects) : null)
  const enrolledSubjectNames = useMemo(
    () =>
      Array.from(
        new Set(
          (allAvailableCurriculums.length > 0 ? allAvailableCurriculums : enrolledCurriculums || [])
            .map((c) => (c?.category || '').trim())
            .filter(Boolean)
        )
      ),
    [allAvailableCurriculums, enrolledCurriculums]
  )
  const [crashScheduleState, setCrashScheduleState] = useState(() => {
    const base = getInitialScheduleSnapshot(user.id, studyPlan, studyPlan?.target_exam_date || null)
    return ensureCrashCourseInSchedule(base, {
      classLevel: effectiveClassLevel,
      stream: effectiveStream,
      enrolledSubjects: enrolledSubjectNames,
      candidates: crashScheduleCandidates,
    })
  })
  useEffect(() => {
    const reconciled = hydrateAndReconcileSchedule(user.id, studyPlan, studyPlan?.target_exam_date || null)
    setCrashScheduleState(
      ensureCrashCourseInSchedule(reconciled, {
        classLevel: effectiveClassLevel,
        stream: effectiveStream,
        enrolledSubjects: enrolledSubjectNames,
        candidates: crashScheduleCandidates,
      })
    )
    return subscribeSchedule(user.id, (next) =>
      setCrashScheduleState(
        ensureCrashCourseInSchedule(next, {
          classLevel: effectiveClassLevel,
          stream: effectiveStream,
          enrolledSubjects: enrolledSubjectNames,
          candidates: crashScheduleCandidates,
        })
      )
    )
  }, [user.id, studyPlan, effectiveClassLevel, effectiveStream, enrolledSubjectNames, crashScheduleCandidates])

  const todayIsoDate = todayIST()
  const focusCrashDate = defaultCrashCourseSelectedDate(todayIsoDate)
  const todayCrashDay = getCrashCourseDayByDate(focusCrashDate, effectiveClassLevel, effectiveStream)
  const todayCrashDayNumber = todayCrashDay?.dayNumber ?? 1
  const todayCrashTasks = crashScheduleState.tasks.filter(
    (t) => t.date === focusCrashDate && t.id.startsWith('cc-')
  )
  const todayCrashDoneCount = todayCrashTasks.filter((t) => t.done).length
  const todayCrashTotalCount = todayCrashTasks.length
  const todayCrashPercent =
    todayCrashTotalCount > 0
      ? Math.round((todayCrashDoneCount / todayCrashTotalCount) * 100)
      : todayCrashDay?.type === 'holiday'
      ? 100
      : 0
  const nextTodayTask = todayCrashTasks.find((t) => !t.done) || todayCrashTasks[0] || null
  const todayHeroModuleId = nextTodayTask?.moduleId || activeModule?.id || null
  const todayHeroHref =
    nextTodayTask?.kind === 'mock'
      ? `/dashboard/${user.id}/exam/${encodeURIComponent(nextTodayTask.id)}`
      : todayHeroModuleId
      ? `/dashboard/${user.id}/class/${todayHeroModuleId}?crashcourse&day=${todayCrashDayNumber}`
      : `/dashboard/${user.id}/class?crashcourse&day=${todayCrashDayNumber}`
  const hasPurchasedCrashCourse = Boolean(entitlement?.hasCrashCourse)
  const todayHeroUnlock = evaluateCrashDayUnlock({
    dayNumber: todayCrashDayNumber,
    date: focusCrashDate,
    hasCrashCourse: hasPurchasedCrashCourse,
    purchasedClassLevel: entitlement?.lockedClassLevel,
    targetClassLevel: effectiveClassLevel,
    todayIso: todayIsoDate,
    unlockAllCrashDays: Boolean(entitlement?.unlockAllCrashDays),
  })

  const itemsBeforeAndTools: NavItem[] = [
    { id: 'home', label: 'Home', icon: 'home', onSelect: () => goToView('home') },
    ...(canOpenSyllabus ? [{ id: 'syllabus' as const, label: 'Syllabus', icon: 'menu_book', onSelect: () => goToView('syllabus') }] : []),
    { id: 'schedule', label: 'Schedule', icon: 'calendar_month', onSelect: () => goToView('schedule') },
    { id: 'practice', label: 'Practice', icon: 'edit_note', onSelect: () => goToView('practice') },
    {
      id: 'tools',
      label: 'Tools',
      icon: 'widgets',
      onSelect: () => {
        if (view === 'tools') {
          setToolsExpanded((prev) => !prev)
        } else {
          setToolsExpanded(true)
          goToView('tools')
        }
      },
    },
  ]

  const itemsAfterTools: NavItem[] = [
    { id: 'tokens', label: 'Tokens', icon: 'toll', onSelect: () => goToView('tokens') },
    { id: 'progress', label: 'Progress', icon: 'insights', onSelect: () => goToView('progress') },
    { id: 'leaderboard', label: 'Leaderboard', icon: 'trophy', onSelect: () => goToView('leaderboard') },
  ]

  const renderToolsSubNav = (onSelectTool?: () => void) => (
    <AnimatePresence initial={false}>
      {toolsExpanded && (
        <motion.div
          key="dashboard-tools-subnav"
          initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <div className="mt-1.5 space-y-0.5 border-l border-border-subtle pl-3">
            {STUDY_TOOLS_CATALOG.map((t) => (
              <Link
                key={t.slug}
                href={getToolHref(user.id, t.slug)}
                onClick={onSelectTool}
                className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-base">
                    {t.icon}
                  </span>
                  <span className="truncate">{t.shortLabel}</span>
                </span>
                {t.comingSoon && (
                  <span className="shrink-0 text-[10px] opacity-70">Soon</span>
                )}
              </Link>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const firstName = studentName.split(' ')[0]

  const iconButtonClass =
    'inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'
  const headerTextButtonClass =
    'inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border-subtle bg-surface px-0 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm lg:px-3.5'
  const textButtonClass =
    'inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'

  return (
    <div className="min-h-full font-body-md text-body-md text-ink-primary bg-canvas botanical-pattern antialiased selection:bg-primary selection:text-white">
      
      {/* ========================================================================= */}
      {/* 1. SIDE NAVIGATION (Desktop Fixed Shell: w-64)                           */}
      {/* ========================================================================= */}
      <aside className="fixed left-0 top-0 z-40 hidden h-[100dvh] w-64 flex-col justify-between overflow-hidden border-r border-border-subtle bg-canvas p-5 md:flex">
        {/* Top Area: Brand & Navigation */}
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden">
          <Link
            href={`/dashboard/${user.id}`}
            className="group flex shrink-0 items-center gap-3 rounded-lg px-1 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
          >
            <AnaxlyLogoMark className="h-9 w-9 shrink-0 shadow-xs transition-transform group-hover:scale-105" />
            <div>
              <p className="font-editorial text-2xl leading-none text-ink-primary">Anaxly</p>
            </div>
          </Link>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden pr-1">
            <DashboardNav items={itemsBeforeAndTools} activeId={activeNav} ariaLabel="Main navigation" />
            {renderToolsSubNav()}
            <DashboardNav items={itemsAfterTools} activeId={activeNav} ariaLabel="Secondary navigation" />
          </div>
        </div>

        {/* Bottom: settings */}
        <div className="shrink-0 border-t border-border-subtle pt-4">
          <Link
            href={`/dashboard/${user.id}/settings`}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-xl">settings</span>
            <span>Settings</span>
          </Link>
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* 2. MAIN WORKSPACE & TOP BAR                                               */}
      {/* ========================================================================= */}
      <div className="md:pl-64 flex flex-col min-h-screen">
        
        {/* Top Sticky Bar */}
        <header className="sticky top-0 z-30 flex w-full items-center justify-between gap-3 border-b border-border-subtle/80 bg-canvas/90 px-4 py-3 backdrop-blur-md sm:px-6 md:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              className={`${iconButtonClass} md:hidden`}
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <span aria-hidden="true" className="material-symbols-outlined">menu</span>
            </button>
            <div className="min-w-0">
              {(view === 'home' || VIEW_META[view].subtitle) && (
                <p className="truncate text-sm text-ink-muted" suppressHydrationWarning>
                  {view === 'home' ? todayFormatted : VIEW_META[view].subtitle}
                </p>
              )}
              <h1 className="truncate font-editorial text-xl leading-tight text-ink-primary sm:text-2xl" suppressHydrationWarning>
                {view === 'home' ? `${greeting}, ${firstName}` : VIEW_META[view].title}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <TokenBalancePill
              userId={user.id}
              initialBalance={profile.token_balance}
              onSelect={() => goToView('tokens')}
            />
            <FocusPointsPill
              initialPoints={typeof profile?.focus_points === 'number' ? profile.focus_points : 100}
              onSelect={() => goToView('leaderboard')}
            />
            <div className="relative">
              <button
                type="button"
                onClick={() => goToView('notifications')}
                className={`${iconButtonClass} ${
                  view === 'notifications' ? 'border-accent-primary bg-accent-primary-soft text-primary' : ''
                }`}
                aria-label={
                  notifBadge.unreadCount > 0
                    ? `Notifications, ${notifBadge.unreadCount} unread`
                    : 'Notifications'
                }
                aria-current={view === 'notifications' ? 'page' : undefined}
              >
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-xl"
                  style={{ fontVariationSettings: view === 'notifications' ? '"FILL" 1' : '"FILL" 0' }}
                >
                  notifications
                </span>
              </button>
              {notifBadge.unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-canvas ${
                    notifBadge.hasFocusDrop ? 'bg-red-600' : 'bg-primary'
                  }`}
                />
              )}
            </div>

            <div className="mx-1 hidden h-6 w-px bg-border-subtle sm:block" />

            <UserMenu
              userId={user.id}
              name={studentName}
              email={user.email}
              avatarUrl={studentAvatar}
              track={studentTrack}
              onOpenQuickPreferences={() => setPreferencesOpen(true)}
              onOpenProgress={() => goToView('progress')}
            />
          </div>
        </header>

{/* ======================================================================= */}
        {/* DASHBOARD CORE CANVAS (DISCOVER → LEARN → PRACTICE → REVIEW LOOP)       */}
        {/* ======================================================================= */}
        <main className="flex-1 px-4 sm:px-10 lg:px-12 py-8 max-w-[1536px] w-full mx-auto space-y-10">
          
          {(view === 'home') && (<>
          <RecoveryQuestCard userId={user.id} />
          {/* SECTION 1: CRASH COURSE HERO CARD (Deep Primary + Today's Completion Ring) */}
          <section aria-labelledby="continue-heading">
            <DashCard tone="primary" size="lg" className="relative overflow-hidden md:p-10">
              <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                <div className="space-y-6 lg:col-span-8">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span id="continue-heading" className="font-medium text-white/85">
                      Day {todayCrashDayNumber} crash course
                    </span>
                    <span className="text-white/60">· {formatShortISTDate(focusCrashDate)}</span>
                    {todayCrashDay?.type === 'mock' && (
                      <span className="rounded-md border border-[var(--tone-amber-border)]/45 bg-[var(--tone-amber-soft)]/15 px-2 py-0.5 text-xs font-medium text-[var(--tone-amber-soft)]">
                        Weekly 3-hr mock
                      </span>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <h2 className="font-editorial text-3xl leading-[1.12] text-white md:text-5xl">
                      {todayCrashDay?.type === 'holiday'
                        ? todayCrashDay.holidayTitle || 'Scheduled rest day'
                        : nextTodayTask?.title || activeModule?.title || `Day ${todayCrashDayNumber} Sessions`}
                    </h2>
                    <p className="max-w-prose text-base leading-relaxed text-white/80">
                      {todayCrashDay?.type === 'holiday'
                        ? 'No scheduled classes today. Review past notes or open the study tools.'
                        : todayCrashTotalCount > 0
                        ? `${todayCrashDoneCount} of ${todayCrashTotalCount} crash course items completed for Day ${todayCrashDayNumber}.`
                        : activeModule?.description || 'Start today’s live crash course session on the chalkboard.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {todayCrashDay?.type !== 'holiday' && (
                      todayHeroUnlock.unlocked ? (
                        <Link
                          id="primary-resume-btn"
                          className={
                            hasPurchasedCrashCourse
                              ? 'inline-flex min-h-12 items-center gap-2.5 rounded-lg bg-white px-6 py-3 text-base font-semibold text-accent-primary shadow-xs transition-colors hover:bg-accent-primary-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-accent-primary'
                              : 'inline-flex min-h-12 items-center gap-2.5 rounded-lg border border-white/35 bg-white/15 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/25 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'
                          }
                          href={todayHeroHref}
                          prefetch={todayHeroHref.includes('/exam/') ? false : undefined}
                          onClick={(e) => handleModuleClick(e, todayHeroModuleId || undefined)}
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-xl" style={{ fontVariationSettings: '"FILL" 1' }}>
                            play_arrow
                          </span>
                          <span>
                            {nextTodayTask?.kind === 'mock'
                              ? 'Open 3-hr mock'
                              : todayCrashDoneCount > 0
                              ? 'Continue today’s class'
                              : 'Start today’s class'}
                          </span>
                        </Link>
                      ) : (
                        <button
                          id="primary-resume-btn"
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="inline-flex min-h-12 cursor-not-allowed items-center gap-2.5 rounded-lg border border-white/25 bg-transparent px-5 py-3 text-sm font-semibold text-white/75"
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-lg opacity-60">play_arrow</span>
                          <span className="line-through">Start today’s class</span>
                          <span className="rounded-md border border-white/20 bg-transparent px-2 py-0.5 text-[11px] font-medium text-white/80">
                            {todayHeroUnlock.reason === 'crash_before_date'
                              ? `Starts ${formatShortISTDate(focusCrashDate)}`
                              : 'Pass required'}
                          </span>
                        </button>
                      )
                    )}

                    {!hasPurchasedCrashCourse && (
                      <Link
                        id="hero-buy-crash-course-btn"
                        href="/pricing#crash-course"
                        className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-semibold text-accent-primary shadow-sm transition-colors hover:bg-accent-primary-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-accent-primary"
                      >
                        <span>Buy Crash Course</span>
                        <span aria-hidden="true" className="material-symbols-outlined text-lg">arrow_forward</span>
                      </Link>
                    )}

                  </div>
                </div>

                {/* Progress ring: Today's Crash Course Content Completion % */}
                <div className="flex items-center gap-5 lg:col-span-4 lg:justify-end">
                  <div
                    className="relative h-32 w-32 shrink-0"
                    role="img"
                    aria-label={`${todayCrashPercent}% of Day ${todayCrashDayNumber} crash course content complete`}
                  >
                    <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                      <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="10" />
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        stroke={todayCrashPercent > 0 ? '#6EE7B7' : '#FFFFFF'}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 52}
                        strokeDashoffset={2 * Math.PI * 52 * (1 - Math.min(100, Math.max(0, todayCrashPercent)) / 100)}
                        className="transition-[stroke-dashoffset] duration-500 ease-out"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-3xl font-semibold tabular-nums leading-none text-white">{todayCrashPercent}%</span>
                      <span className="mt-1 text-xs text-white/75">today</span>
                    </div>
                  </div>
                  <div className="text-sm leading-snug text-white/85 lg:hidden xl:block">
                    <p className="font-medium tabular-nums">
                      {todayCrashTotalCount > 0
                        ? `${todayCrashDoneCount} / ${todayCrashTotalCount} tasks`
                        : `Day ${todayCrashDayNumber}`}
                    </p>
                    <p className="text-xs text-white/65 mt-0.5">
                      {todayCrashDay?.sessions?.length
                        ? `${todayCrashDay.sessions.length} classes today`
                        : todayCrashDay?.type === 'mock'
                        ? 'Sunday mock'
                        : 'Rest day'}
                    </p>
                  </div>
                </div>
              </div>
            </DashCard>
          </section>

          </>)}
          {view === 'leaderboard' && <LeaderboardView />}
          {view === 'notifications' && <NotificationsView userId={user.id} />}
          {(view === 'progress') && (<>
          {/* SECTION 2: STUDY RHYTHM (stats, activity chart, weekly streak) */}
          <section id="consistency-section" aria-labelledby="rhythm-heading" className="space-y-5">
            <SectionHeader
              title={<span id="rhythm-heading">Your study rhythm</span>}
            />

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <DashCard size="md" className="lg:col-span-5">
                <DailyActivityChart records={progressRecords} />
              </DashCard>

              <div className="grid grid-cols-2 gap-4 lg:col-span-7">
                <StatTile
                  tone="amber"
                  icon={<span aria-hidden="true" className="material-symbols-outlined text-sm">bolt</span>}
                  label="Day streak"
                  value={currentStreak}
                  unit={currentStreak === 1 ? 'day' : 'days'}
                  hint={currentStreak > 0 ? 'Keep it going today' : 'Start your streak today'}
                />
                <StatTile
                  tone="cobalt"
                  icon={<span aria-hidden="true" className="material-symbols-outlined text-sm">schedule</span>}
                  label="Hours studied"
                  value={studyHours}
                  unit="hrs"
                  hint={Number(studyHours) > 0 ? 'Across all sessions' : 'No study time recorded yet'}
                />
                <StatTile
                  tone="sage"
                  role="button"
                  tabIndex={0}
                  onClick={() => document.getElementById('lesson-history-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  onKeyDown={(e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      document.getElementById('lesson-history-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  }}
                  className="cursor-pointer transition-[border-color,background-color,transform] hover:border-ink-muted active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                  aria-label={`Chapters completed: ${completedChaptersCount} of ${totalChaptersCount}. Scroll to lesson history.`}
                  icon={<span aria-hidden="true" className="material-symbols-outlined text-sm">task_alt</span>}
                  label="Chapters completed"
                  value={`${completedChaptersCount} of ${totalChaptersCount}`}
                  unit="done"
                  hint={completedChaptersCount > 0 ? `${completedChaptersCount} chapters done · View history below` : 'Finish every lesson in a chapter to complete it'}
                />
                <StatTile
                  tone="teal"
                  icon={<span aria-hidden="true" className="material-symbols-outlined text-sm">school</span>}
                  label="Lessons mastered"
                  value={totalMasteryLessons}
                  hint={totalMasteryLessons > 0 ? 'Verified by mastery checks' : 'Finish a lesson to begin'}
                />
              </div>
            </div>

            {/* Moved Activity Overview Cards: Focus standing, Total tokens used, Parent alerts, Tutor rating */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-[24px] border border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)]/50 p-1.5 lg:col-span-5">
                <div className="flex h-full flex-col justify-between gap-4 rounded-[18px] border border-border-subtle/80 bg-surface p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-ink-muted">Focus standing</p>
                      <div className="mt-1 flex items-baseline gap-2.5">
                        <span className="text-3xl font-semibold tracking-tight tabular-nums text-[var(--tone-cobalt-ink)]">
                          {notifSummary ? notifSummary.focusPoints : '--'}
                        </span>
                        <span className="text-xs font-medium text-ink-muted">
                          Focus Points · Rank #{notifSummary ? notifSummary.rank : '--'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${
                        (notifSummary?.focusDrops7d ?? 0) > 0
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]'
                      }`}
                    >
                      <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                      {notifSummary
                        ? `${notifSummary.focusDrops7d} drop${notifSummary.focusDrops7d === 1 ? '' : 's'} (7d)`
                        : 'Loading'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                    <span>
                      {notifSummary
                        ? `${notifSummary.cohortLabel} · ${notifSummary.weeklyFocusPoints} weekly FP across ${notifSummary.totalPeers} classmate${notifSummary.totalPeers === 1 ? '' : 's'}`
                        : 'Syncing class standing and Focus ledger'}
                    </span>
                    <button
                      type="button"
                      onClick={() => goToView('leaderboard')}
                      className="cursor-pointer font-medium text-primary hover:underline"
                    >
                      Leaderboard
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 lg:col-span-7">
                <div className="flex flex-col justify-between rounded-2xl border border-[var(--tone-amber-border)] border-t-2 border-t-[var(--tone-amber-ink)] bg-surface p-4">
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Total tokens used</span>
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]">
                      <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-[var(--tone-amber-ink)]">
                    {notifSummary ? notifSummary.tokensUsedTotal : '--'}
                  </p>
                  <button
                    type="button"
                    onClick={() => goToView('tokens')}
                    className="mt-1 cursor-pointer text-left text-xs font-medium text-primary hover:underline"
                  >
                    {notifSummary
                      ? `${notifSummary.tokensUsed7d} in 7d · ${notifSummary.tokenBalance} left`
                      : 'Open wallet'}
                  </button>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-[var(--tone-plum-border)] border-t-2 border-t-[var(--tone-plum-ink)] bg-surface p-4">
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Parent alerts sent</span>
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tone-plum-border)] bg-[var(--tone-plum-soft)] text-[var(--tone-plum-ink)]">
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-[var(--tone-plum-ink)]">
                    {notifSummary ? notifSummary.parentEmailsSent : '--'}
                  </p>
                  <Link
                    href={`/dashboard/${user.id}/settings?tab=parent`}
                    className="mt-1 text-xs font-medium text-primary hover:underline"
                  >
                    Parent settings
                  </Link>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-[var(--tone-sage-border)] border-t-2 border-t-[var(--tone-sage-ink)] bg-surface p-4">
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Tutor rating</span>
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]">
                      <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-[var(--tone-sage-ink)]">
                    {notifSummary?.avgTutorRating != null ? `${notifSummary.avgTutorRating.toFixed(1)}/10` : '--'}
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary tabular-nums">
                    {notifSummary ? `${notifSummary.streakDays}d active streak` : 'Recent classes'}
                  </p>
                </div>
              </div>
            </div>

            {/* Enhanced Daily Streak & Token Rewards */}
            <StreakRewardsCard initialStreak={currentStreak} longestStreak={profile.longest_streak} />

            {/* Crash Course Milestone Strip grounded in live Day status */}
            <DashCard size="md" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h3 className="font-editorial text-xl text-ink-primary">
                  Day {todayCrashDayNumber} of 45
                </h3>
                <p className="text-sm text-ink-secondary">
                  {todayCrashTotalCount > 0
                    ? `${todayCrashDoneCount} of ${todayCrashTotalCount} scheduled items finished today (${todayCrashPercent}%).`
                    : todayCrashDay?.holidayTitle || 'Keep your daily momentum steady with practice sets or revision.'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => goToView('schedule')}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-ink-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-base text-primary">calendar_month</span>
                  <span>View 45-day plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => goToView('tools')}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-base">auto_awesome</span>
                  <span>Open study tools</span>
                </button>
              </div>
            </DashCard>
          </section>

          {/* SECTION 3: LESSON HISTORY (Restored from real user_progress records) */}
          <section id="lesson-history-section" aria-labelledby="lesson-history-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="lesson-history-heading" className="font-editorial text-2xl text-ink-primary">
                  Lesson history
                </h2>
                <p className="text-sm text-ink-secondary">
                  Real classes you started or completed, with direct links to review or resume.
                </p>
              </div>
              <div role="tablist" aria-label="Filter lesson history" className="inline-flex rounded-xl border border-border-subtle bg-surface p-1">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'in_progress', label: 'In progress' },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={historyFilter === tab.id}
                    onClick={() => setHistoryFilter(tab.id)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      historyFilter === tab.id
                        ? 'bg-primary text-white'
                        : 'text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const modMap = new Map(modules.map((m) => [m.id, m]))
              const currMap = new Map(allAvailableCurriculums.map((c) => [c.id, c]))
              const items = progressRecords
                .filter((p) => p.status === 'completed' || p.status === 'in_progress' || !!p.completed_at || !!p.started_at)
                .map((p) => {
                  const mod = modMap.get(p.syllabus_module_id)
                  const curr = mod ? currMap.get(mod.curriculum_id) : undefined
                  const isDone = p.status === 'completed' || Boolean(p.completed_at)
                  const sortTs = new Date(p.completed_at || p.started_at || 0).getTime()
                  return { p, mod, curr, isDone, sortTs }
                })
                .filter((item) => item.mod && (historyFilter === 'all' || (historyFilter === 'completed' ? item.isDone : !item.isDone)))
                .sort((a, b) => b.sortTs - a.sortTs)
                .slice(0, 30)

              if (items.length === 0) {
                return (
                  <DashCard size="sm">
                    <p className="text-sm text-ink-muted">
                      {historyFilter === 'all'
                        ? 'No lessons recorded yet. Start a class from Home or Schedule to build your history.'
                        : `No ${historyFilter === 'completed' ? 'completed' : 'in-progress'} lessons yet.`}
                    </p>
                  </DashCard>
                )
              }

              return (
                <div className="space-y-2.5">
                  {items.map(({ p, mod, curr, isDone }) => {
                    const dateLabel = p.completed_at || p.started_at
                      ? new Date(p.completed_at || p.started_at || '').toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : ''
                    return (
                      <div
                        key={p.id || p.syllabus_module_id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface px-4 py-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="truncate text-sm font-medium text-ink-primary">{mod!.title}</p>
                          <p className="truncate text-xs text-ink-muted">
                            {curr?.title || 'Curriculum'}
                            {dateLabel ? ` · ${dateLabel}` : ''}
                            {typeof p.score === 'number' ? ` · Quiz ${Math.round(p.score)}%` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                              isDone
                                ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]'
                                : 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]'
                            }`}
                          >
                            {isDone ? 'Done' : 'In progress'}
                          </span>
                          <Link
                            href={`/dashboard/${user.id}/class/${mod!.id}`}
                            className="inline-flex min-h-9 items-center rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
                          >
                            {isDone ? 'Review' : 'Resume'}
                          </Link>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </section>

          </>)}
          {(view === 'schedule') && (
            <ScheduleView
              userId={user.id}
              studyPlan={studyPlan}
              planExamDate={studyPlan?.target_exam_date || null}
              chapters={scheduleChapters}
              classLevel={entitlement?.lockedClassLevel || profile.class_level}
              stream={effectiveStream}
              enrolledSubjects={enrolledSubjectNames}
              entitlement={entitlement}
            />
          )}
          {(view === 'tools') && (
            <ToolsHubView
              userId={user.id}
              classLevel={effectiveClassLevel}
              unlockComingSoon={hasUnlimitedAccess}
            />
          )}
          {(view === 'tokens') && (
            <TokenStoreView
              userId={user.id}
              userEmail={user.email || null}
              studentName={studentName}
              initialBalance={profile.token_balance ?? 0}
              hasCrashCourse={Boolean(entitlement?.hasCrashCourse)}
            />
          )}
          {(view === 'home') && (
          <HomeExtras
            userId={user.id}
            studyPlan={studyPlan}
            activeModuleId={activeModule?.id || null}
            activeModuleTitle={activeModule?.title || null}
            classLevel={effectiveClassLevel}
            stream={effectiveStream}
            enrolledSubjects={enrolledSubjectNames}
            entitlement={entitlement}
            candidates={crashScheduleCandidates}
            onOpenQuiz={() => setQuizModalOpen(true)}
            onOpenSchedule={() => goToView('schedule')}
            onOpenPractice={() => goToView('practice')}
            onOpenTools={() => goToView('tools')}
          />
          )}
          {(view === 'practice') && (
            <CrashCoursePracticeView
              userId={user.id}
              classLevel={effectiveClassLevel}
              stream={effectiveStream}
              studyPlan={studyPlan}
              candidates={scheduleChapters}
              curriculums={allAvailableCurriculums}
              activeModuleId={activeModule?.id || null}
              entitlement={entitlement}
            />
          )}
          {(view === 'learn') && (<>
          {/* SECTION 4: ENROLLED SUBJECTS & SCHOLAR TRACKS */}
          <section id="enrolled-subjects-section" className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-editorial text-2xl text-ink-primary leading-tight">
                  Your subjects
                </h3>
                <p className="text-sm text-ink-secondary mt-0.5">
                  Progress in each subject.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setCoursesDialogOpen(true)}
                  className="text-xs text-primary hover:text-accent-hover font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Manage subjects</span>
                  <span className="material-symbols-outlined text-base">chevron_right</span>
                </button>
              </div>
            </div>

            {subjectCards.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {subjectCards.map((card, idx) => (
                  <div
                    key={card.curriculum.id || idx}
                    className={`bg-surface rounded-2xl border border-border-subtle ${card.tone.topRule} p-6 shadow-soft flex flex-col justify-between hover:border-border-strong transition-colors`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className={`w-9 h-9 rounded-xl border flex items-center justify-center ${card.tone.iconBox}`}>
                          <span className="material-symbols-outlined text-xl">{card.iconName}</span>
                        </span>
                        {card.statusLabel && (
                          <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${card.tone.chip}`}>
                            {card.statusLabel}
                          </span>
                        )}
                      </div>

                      <div>
                        <h4 className="text-base font-semibold text-ink-primary">
                          {card.curriculum.title}
                        </h4>
                        <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
                          {card.completedCount} of {card.totalCount} chapters completed · Active topic: {card.activeTopicTitle.split(':')[0]}.
                        </p>
                      </div>

                      {/* Progress bar */}
                      <div className="space-y-1.5 pt-2">
                        <div className="flex justify-between text-xs text-ink-muted">
                          <span>Syllabus Completed</span>
                          <span className="text-ink-primary font-medium">{card.percent}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-border-subtle overflow-hidden">
                          <div
                            className={`h-full ${card.progressBg} rounded-full transition-[width] duration-500`}
                            style={{ width: `${card.percent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-6 mt-4 border-t border-border-subtle flex items-center justify-between">
                      <button
                        onClick={() => {
                          openSyllabus(card.curriculum.id)
                        }}
                        className="text-xs text-ink-secondary hover:text-ink-primary font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-base text-secondary">menu_book</span>
                        <span>Open Syllabus</span>
                      </button>
                      {todayHeroUnlock.unlocked ? (
                        <Link
                          className="text-xs text-ink-primary hover:text-primary font-medium inline-flex items-center gap-1"
                          href={card.nextModuleId ? `/dashboard/${user.id}/class/${card.nextModuleId}` : `/dashboard/${user.id}/class`}
                          onClick={(e) => handleModuleClick(e, card.nextModuleId || activeModule?.id)}
                        >
                          <span>Enter Subject</span>
                          <span className="material-symbols-outlined text-sm">arrow_forward</span>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-canvas-soft px-2 py-1 text-[11px] font-medium text-ink-muted">
                          <span aria-hidden="true" className="material-symbols-outlined text-xs">lock</span>
                          <span>
                            {todayHeroUnlock.reason === 'crash_before_date'
                              ? `Starts ${formatShortISTDate(focusCrashDate)}`
                              : 'Crash Course'}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center bg-surface rounded-2xl border border-border-subtle space-y-3">
                <span className="material-symbols-outlined text-3xl text-ink-muted">menu_book</span>
                <p className="font-headline-sm text-ink-primary">No Your subjects</p>
                <p className="font-body-md text-ink-secondary text-sm max-w-sm mx-auto">
                  You haven't picked any subjects yet.
                </p>
                <button
                  onClick={() => setCoursesDialogOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white font-semibold font-label-md text-sm hover:bg-accent-hover cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">add</span>
                  <span>Browse subjects</span>
                </button>
              </div>
            )}
          </section>

          </>)}
          {(view === 'syllabus' || view === 'learn') && !canOpenSyllabus && (
            <section className="rounded-3xl border border-border-subtle bg-surface p-8 text-center space-y-4">
              <h2 className="font-editorial text-2xl text-ink-primary">Full Syllabus opens at Main Launch</h2>
              <p className="mx-auto max-w-md text-sm text-ink-secondary">
                Right now only your 45-Day Crash Course is active. Use Schedule, Practice, and Study Tools for your Crash Course chapters.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => goToView('schedule')}
                  className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
                >
                  Open Crash Course schedule
                </button>
              </div>
            </section>
          )}
          {(view === 'syllabus' || view === 'learn') && canOpenSyllabus && (
      <div className="w-full bg-surface border border-border-subtle rounded-3xl overflow-hidden shadow-xs flex flex-col text-ink-primary">
          {/* Header */}
          <div className="p-6 md:p-7 border-b border-border-subtle bg-surface/95 flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-headline-md text-2xl md:text-3xl text-ink-primary tracking-tight">
                  Syllabus
                </h2>
              </div>
              {!canOpenSyllabus && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-canvas-soft/80 px-3 py-1.5 text-xs font-medium text-ink-secondary backdrop-blur-xs">
                  <span aria-hidden="true" className="material-symbols-outlined text-sm">schedule</span>
                  <span>Coming soon</span>
                </span>
              )}
            </div>

            {/* Subject Selector Tabs */}
            {syllabusSubjects.length > 1 && (
              <div
                aria-hidden={!canOpenSyllabus ? 'true' : undefined}
                className={`flex items-center gap-2 mt-2 pt-3 border-t border-border-subtle/60 overflow-x-auto no-scrollbar ${
                  !canOpenSyllabus ? 'pointer-events-none select-none blur-[2px] opacity-65' : ''
                }`}
              >
                <span className="font-label-micro text-xs text-ink-muted shrink-0 mr-1">
                  Subject:
                </span>
                {syllabusSubjects.map((sub) => {
                  const isSelected = activeSyllabusCategory === sub
                  return (
                    <button
                      key={sub}
                      type="button"
                      disabled={!canOpenSyllabus}
                      onClick={() => {
                        setSelectedSyllabusCategory(sub)
                        const firstCh = mainSyllabusCurriculums.find((c) => (c.category || 'General') === sub)
                        if (firstCh) setSelectedSyllabusCurriculumId(firstCh.id)
                      }}
                      className={`px-3.5 py-1.5 rounded-xl font-label-micro text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-ink-primary text-white shadow-xs'
                          : 'border border-border-subtle bg-canvas hover:bg-surface-container-low text-ink-secondary'
                      }`}
                    >
                      {sub}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Syllabus Body: blurred preview + Coming Soon overlay until Next Year launch */}
          <div className="relative flex-1 overflow-hidden">
          <div
            aria-hidden={!canOpenSyllabus ? 'true' : undefined}
            className={`p-6 md:p-7 space-y-6 ${
              !canOpenSyllabus ? 'pointer-events-none select-none blur-[4px] opacity-75' : 'overflow-y-auto'
            }`}
          >
            {/* Chapters Navigator */}
            {currentSubjectChapters.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-ink-secondary">
                    Chapters ({currentSubjectChapters.length})
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {currentSubjectChapters.map((ch, idx) => {
                    const isSelected = activeSyllabusChapter?.id === ch.id
                    const chModules = modules.filter((m) => m.curriculum_id === ch.id)
                    const chDone = chModules.filter((m) => isModuleComplete(m.id)).length
                    const chPercent = chModules.length > 0 ? Math.round((chDone / chModules.length) * 100) : 0

                    return (
                      <button
                        key={ch.id}
                        onClick={() => setSelectedSyllabusCurriculumId(ch.id)}
                        className={`p-3.5 rounded-2xl border text-left transition-[border-color,background-color,box-shadow] cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                          isSelected
                            ? 'border-primary bg-primary/5 ring-1 ring-primary shadow-xs'
                            : 'border-border-subtle bg-canvas hover:bg-surface-container-low'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-label-micro text-xs text-primary font-bold">
                              Chapter {ch.order_index ?? idx + 1}
                            </span>
                            <span className="font-label-micro text-xs text-ink-muted">
                              {chModules.length} lessons
                            </span>
                          </div>
                          <p className="font-label-md text-sm font-semibold text-ink-primary line-clamp-1">
                            {ch.title.replace(/^Class\s+\d+\s+[^:]+:\s*/i, '')}
                          </p>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-border-subtle/50 flex items-center justify-between">
                          <span className="font-label-micro text-xs text-ink-muted">
                            {chPercent}% Complete
                          </span>
                          <span className={`w-2 h-2 rounded-full ${chPercent === 100 ? 'bg-secondary' : chPercent > 0 ? 'bg-primary' : 'bg-surface-container-high'}`} />
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="p-6 text-center rounded-2xl bg-canvas border border-border-subtle">
                <p className="font-body-md text-sm text-ink-secondary">
                  No chapters available for this subject yet.
                </p>
              </div>
            )}

            {/* Active Chapter Written Syllabus Summary Card */}
            {activeSyllabusChapter && (
              <div className="p-5 md:p-6 rounded-2xl bg-canvas border border-border-subtle space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-xs text-ink-muted">
                      Chapter {activeSyllabusChapter.order_index ?? 1}
                    </span>
                    <h3 className="font-headline-md text-xl font-bold text-ink-primary mt-0.5">
                      {activeSyllabusChapter.title}
                    </h3>
                  </div>
                  <p className="text-sm text-ink-muted">
                    {activeChapterCapsules.length} lessons · {activeSyllabusChapter.estimated_duration_minutes || activeChapterCapsules.length * 15} min
                  </p>
                </div>

                <div className="pt-2 border-t border-border-subtle/60">
                  <span className="font-label-micro text-xs text-ink-muted block mb-1">
                    About this chapter
                  </span>
                  <p className="font-body-md text-sm text-ink-primary leading-relaxed">
                    {activeSyllabusChapter.description || ''}
                  </p>
                </div>
              </div>
            )}

            {/* Divided Capsules List */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-headline-sm text-lg text-ink-primary">
                    Lessons ({activeChapterCapsules.length})
                  </h4>
                  <p className="font-body-md text-xs text-ink-secondary">
                    15-minute lessons with subtopics and key formulas.
                  </p>
                </div>
              </div>

              {activeChapterCapsules.length > 0 ? (
                <div className="space-y-3.5">
                  {activeChapterCapsules.map((mod, modIdx) => {
                    const prog = progressMap.get(mod.id)
                    const isDone = isModuleComplete(mod.id)
                    const isInProg = isModuleInProgress(mod.id)
                    const status = isDone ? 'completed' : isInProg ? 'in_progress' : (prog?.status || 'not_started')

                    // Safely extract subtopics array
                    const rawSubtopics = mod.subtopics
                    let subtopicsList: Array<{ title: string; formula?: string }> = []
                    if (Array.isArray(rawSubtopics)) {
                      subtopicsList = rawSubtopics.map((item: any) => {
                        if (typeof item === 'string') {
                          return { title: item }
                        } else if (item && typeof item === 'object') {
                          return {
                            title: item.title || item.name || String(item),
                            formula: item.key_formula || item.formula || undefined,
                          }
                        }
                        return { title: String(item) }
                      })
                    } else if (typeof rawSubtopics === 'string') {
                      try {
                        const parsed = JSON.parse(rawSubtopics)
                        if (Array.isArray(parsed)) {
                          subtopicsList = parsed.map((item: any) =>
                            typeof item === 'string' ? { title: item } : { title: item.title || String(item), formula: item.key_formula }
                          )
                        }
                      } catch {
                        subtopicsList = [{ title: rawSubtopics }]
                      }
                    }

                    return (
                      <div
                        key={mod.id}
                        className={`p-5 rounded-2xl border transition-[border-color,background-color,box-shadow] ${
                          isInProg
                            ? 'bg-surface border-primary/40 ring-1 ring-primary/20 shadow-xs'
                            : isDone
                            ? 'bg-surface/90 border-border-subtle'
                            : 'bg-surface border-border-subtle hover:border-ink-muted'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-border-subtle/50">
                          <div className="flex items-center gap-2.5">
                            <span className="text-xs font-semibold text-ink-primary">
                              Lesson {mod.order_index ?? modIdx + 1}
                            </span>
                            <span className="flex items-center gap-1 font-label-micro text-xs text-ink-muted">
                              <span className="material-symbols-outlined text-sm">timer</span>
                              <span>{mod.estimated_minutes || 15} mins</span>
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {isDone ? (
                              <span className="inline-flex items-center gap-1 text-xs text-secondary">
                                <span className="material-symbols-outlined text-sm">check_circle</span>
                                <span>Done</span>
                              </span>
                            ) : isInProg ? (
                              <span className="inline-flex items-center gap-1 text-xs text-primary">
                                <span className="material-symbols-outlined text-sm">play_circle</span>
                                <span>In progress</span>
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {/* Title & Description */}
                        <div className="mt-3 space-y-1.5">
                          <h5 className="font-headline-sm text-base md:text-lg font-semibold text-ink-primary">
                            {mod.title}
                          </h5>
                          {mod.description && (
                            <p className="font-body-md text-xs md:text-sm text-ink-secondary">
                              {mod.description}
                            </p>
                          )}
                        </div>

                        {/* Subtopics breakdown */}
                        {subtopicsList.length > 0 && (
                          <div className="mt-3.5 pt-3 border-t border-border-subtle/40 space-y-2">
                            <span className="font-label-micro text-xs text-ink-muted block">
                              Subtopics and problem areas
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {subtopicsList.map((sub, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="flex items-start gap-2 p-2 rounded-xl bg-canvas border border-border-subtle/60 text-xs"
                                >
                                  <span className="material-symbols-outlined text-sm text-secondary shrink-0 mt-0.5">
                                    arrow_right
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <span className="font-body-md text-ink-primary font-medium">
                                      {sub.title}
                                    </span>
                                    {sub.formula && (
                                      <span className="block font-mono text-xs text-primary font-semibold mt-0.5">
                                        Formula: {sub.formula}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Key Concepts */}
                        {mod.key_concepts && mod.key_concepts.length > 0 && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            <span className="font-label-micro text-xs text-ink-muted mr-1">
                              Key Concepts:
                            </span>
                            <span className="text-xs text-ink-secondary">{mod.key_concepts.join(', ')}</span>
                          </div>
                        )}

                        {/* Launch Action */}
                        <div className="mt-4 pt-3 border-t border-border-subtle/50 flex items-center justify-between">
                          {isDone ? (
                            <button
                              type="button"
                              onClick={() => setNotesDialogOpen(true)}
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm">edit_note</span>
                              <span>View Saved Notes</span>
                            </button>
                          ) : (
                            <span />
                          )}
                          {!(isCurriculumExplicitlyUnlocked(entitlement, mod.curriculum_id) || (mainLaunched && todayHeroUnlock.unlocked)) ? (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas-soft/85 px-3.5 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs">
                              <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                              <span>
                                {!isCurriculumExplicitlyUnlocked(entitlement, mod.curriculum_id) && !mainLaunched
                                  ? 'Coming soon'
                                  : !todayHeroUnlock.unlocked && todayHeroUnlock.reason === 'crash_before_date'
                                  ? `Starts ${formatShortISTDate(focusCrashDate)}`
                                  : 'Coming soon'}
                              </span>
                            </span>
                          ) : (
                            <Link
                              href={`/dashboard/${user.id}/class/${mod.id}`}
                              onClick={(e) => {
                                handleModuleClick(e, mod.id)
                                setSyllabusModalOpen(false)
                              }}
                              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-label-md text-xs font-semibold transition-colors ${
                                isInProg
                                  ? 'bg-primary hover:bg-accent-hover text-white font-semibold shadow-xs'
                                  : isDone
                                  ? 'border border-border-subtle hover:bg-canvas text-ink-primary'
                                  : 'bg-primary hover:bg-accent-hover text-white font-semibold shadow-xs'
                              }`}
                            >
                              <span className="material-symbols-outlined text-sm">
                                {isDone ? 'replay' : 'play_arrow'}
                              </span>
                              <span>
                                {isInProg ? 'Resume lesson' : isDone ? 'Review lesson' : 'Start lesson'}
                              </span>
                            </Link>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="p-6 text-center rounded-2xl bg-canvas border border-border-subtle">
                  <p className="font-body-md text-sm text-ink-secondary">
                    No lessons in this chapter yet.
                  </p>
                </div>
              )}
            </div>
          </div>

          {!canOpenSyllabus && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-canvas/55 p-6 backdrop-blur-[2px]">
              <DashCard size="lg" className="max-w-md w-full space-y-4 border-border-subtle bg-surface/95 p-7 text-center shadow-sm">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-canvas-soft text-secondary">
                  <span aria-hidden="true" className="material-symbols-outlined text-2xl">schedule</span>
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-editorial text-2xl text-ink-primary">
                    Full-Year Syllabus — Coming soon
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    The complete chapter-by-chapter syllabus opens next academic year. Your daily crash course classes, schedule, practice sets, and study tools are active right now.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => goToView('schedule')}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-base">calendar_month</span>
                    <span>Open schedule</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToView('tools')}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-base">widgets</span>
                    <span>Study tools</span>
                  </button>
                </div>
              </DashCard>
            </div>
          )}
          </div>
      </div>
          )}
        </main>

      </div>

      {/* ========================================================================= */}
      {/* 4. MODAL: CHAPTER NOTES DIALOG                                            */}
      {/* ========================================================================= */}
      <Dialog open={notesDialogOpen} onOpenChange={setNotesDialogOpen}>
        <DialogContent className="max-w-xl bg-surface border-border-subtle rounded-3xl p-7 text-ink-primary shadow-2xl">
          <DialogHeader>
            <DialogTitle className="font-headline-md text-2xl text-ink-primary">
              {activeModule?.title || 'Chapter Notes'}
            </DialogTitle>
            <DialogDescription className="font-body-md text-ink-secondary">
              Summary and foundational concepts for the current module.
            </DialogDescription>
          </DialogHeader>

          {(() => {
            const activeProgress = activeModule?.id ? progressMap.get(activeModule.id) : null
            const cachedNotes = activeModule?.id ? getCachedBoardNotes(user.id, activeModule.id) : null
            const liveNotesContent = (cachedNotes?.fullSummary || activeProgress?.chapter_notes || '').trim()

            return (
              <div className="space-y-4 my-2">
                {liveNotesContent && liveNotesContent.length > 10 ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-label-micro text-xs text-emerald-800 font-semibold flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                        Notes from class
                      </span>
                      <Link
                        href={`/dashboard/${user.id}/tool/last-minute-revision`}
                        onClick={() => setNotesDialogOpen(false)}
                        className="text-xs text-primary underline hover:text-accent-hover font-medium"
                      >
                        Revision sheet
                      </Link>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0E2016] border border-[#1A3324] text-[#D8EADB] space-y-2 max-h-64 overflow-y-auto font-mono text-xs whitespace-pre-wrap leading-relaxed shadow-inner">
                      {liveNotesContent}
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-canvas border border-border-subtle space-y-2 max-h-60 overflow-y-auto">
                    <span className="font-label-micro text-xs text-ink-muted">
                      Overview & notes
                    </span>
                    <p className="font-body-md text-ink-primary text-sm whitespace-pre-line">
                      {activeModule?.chapter_notes || activeModule?.description || 'Foundational concepts and principles for this chapter.'}
                    </p>
                  </div>
                )}

                {activeCourse && (() => {
                  const courseModuleIds = modules.filter((m) => m.curriculum_id === activeCourse.id).map((m) => m.id)
                  const otherNotes = studentProgress.savedNotes.filter((n) => courseModuleIds.includes(n.moduleId) && n.moduleId !== activeModule?.id)
                  if (otherNotes.length === 0) return null
                  return (
                    <div className="pt-2 border-t border-border-subtle space-y-1.5">
                      <span className="font-label-micro text-xs text-ink-muted">
                        Other Master Notes in {activeCourse.title}:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {otherNotes.map((on) => (
                          <Link
                            key={on.moduleId}
                            href={`/dashboard/${user.id}/class/${on.moduleId}`}
                            onClick={() => setNotesDialogOpen(false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-border-subtle hover:bg-canvas text-xs text-ink-primary"
                          >
                            <span className="material-symbols-outlined text-xs text-secondary">check_circle</span>
                            <span>{on.moduleTitle}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )
                })()}

                {activeModule?.key_concepts && activeModule.key_concepts.length > 0 && (
                  <div className="space-y-2">
                    <span className="font-label-micro text-xs text-ink-muted">
                      Key concepts
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {activeModule.key_concepts.map((concept, idx) => (
                        <span
                          key={idx}
                          className="px-3 py-1 rounded-lg bg-surface-container-low border border-border-subtle text-xs font-label-md text-ink-primary"
                        >
                          {concept}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

          <DialogFooter className="flex gap-2">
            <Link
              href={`/dashboard/${user.id}/progress#lesson-history-section`}
              onClick={() => {
                setNotesDialogOpen(false)
                goToView('progress')
              }}
              className="px-4 py-2 rounded-xl border border-border-subtle text-ink-primary font-label-md hover:bg-canvas cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <span>Lesson history</span>
            </Link>
            <button
              onClick={() => setNotesDialogOpen(false)}
              className="px-4 py-2 rounded-xl border border-border-subtle text-ink-primary font-label-md hover:bg-canvas cursor-pointer"
            >
              Close
            </button>
            {todayHeroUnlock.unlocked ? (
              <Link
                href={activeModule?.id ? `/dashboard/${user.id}/class/${activeModule.id}` : `/dashboard/${user.id}/class`}
                onClick={(e) => {
                  handleModuleClick(e, activeModule?.id)
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white font-semibold font-label-md hover:bg-accent-hover text-center"
              >
                Start live class
              </Link>
            ) : !hasPurchasedCrashCourse ? (
              <Link
                href="/pricing#crash-course"
                className="px-5 py-2 rounded-xl bg-primary text-white font-semibold font-label-md hover:bg-accent-hover text-center"
              >
                Buy Crash Course
              </Link>
            ) : (
              <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-border-subtle bg-canvas-soft text-ink-muted text-xs font-medium">
                <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                <span>Starts {formatShortISTDate(focusCrashDate)}</span>
              </span>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 5. MODAL: SETTINGS & PREFERENCES DIALOG                                  */}
      {/* ========================================================================= */}
      <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
        <DialogContent className="max-w-md bg-surface border-border-subtle rounded-3xl p-7 text-ink-primary shadow-2xl">
          <DialogHeader>
            <DialogTitle className="font-headline-md text-2xl text-ink-primary">
              Quick preferences
            </DialogTitle>
            <DialogDescription className="font-body-md text-ink-secondary text-sm">
              Voice, teaching style and pacing.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSavePreferences} className="space-y-4 my-2">
            {/* Preferred Voice */}
            <div className="space-y-1.5">
              <Label className="font-label-micro text-xs text-ink-muted">
                Tutor voice
              </Label>
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border-subtle bg-surface text-ink-primary text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.desc}
                  </option>
                ))}
              </select>
            </div>

            {/* Learning Style */}
            <div className="space-y-1.5">
              <Label className="font-label-micro text-xs text-ink-muted">
                Teaching style
              </Label>
              <select
                value={selectedStyle}
                onChange={(e) => setSelectedStyle(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border-subtle bg-surface text-ink-primary text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              >
                <option value="socratic">Guided questions</option>
                <option value="direct">Direct (Concise &amp; Factual)</option>
                <option value="visual">Visual (Diagrams &amp; Analogies)</option>
                <option value="storytelling">Storytelling (Contextual Narrative)</option>
              </select>
            </div>

            {/* Pacing */}
            <div className="space-y-1.5">
              <Label className="font-label-micro text-xs text-ink-muted">
                Pacing
              </Label>
              <select
                value={selectedPacing}
                onChange={(e) => setSelectedPacing(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border-subtle bg-surface text-ink-primary text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              >
                <option value="slow_and_thorough">Slow &amp; Thorough</option>
                <option value="standard">Standard</option>
                <option value="fast_and_high_level">Fast &amp; High-Level</option>
              </select>
            </div>

            {/* Class / Grade Level */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="font-label-micro text-xs text-ink-muted">
                  Class
                </Label>
                {entitlement?.lockedClassLevel && (
                  <span className="text-[11px] font-medium text-secondary">
                    Locked to {entitlement.lockedClassLevel}
                  </span>
                )}
              </div>
              <select
                value={entitlement?.lockedClassLevel || selectedClass}
                disabled={Boolean(entitlement?.lockedClassLevel)}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border-subtle bg-surface text-ink-primary text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>

            <div className="pt-3 border-t border-border-subtle flex items-center justify-between">
              <button
                type="button"
                onClick={() => signOutAction()}
                className="text-xs font-label-micro text-primary hover:underline cursor-pointer"
              >
                Sign out
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPreferencesOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border-subtle text-ink-primary font-label-md text-sm hover:bg-canvas active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="px-5 py-2 rounded-xl bg-primary text-white font-semibold font-label-md text-sm hover:bg-accent-hover active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
                >
                  {savingPrefs ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 6. MODAL: MANAGE COURSES DIALOG                                           */}
      {/* ========================================================================= */}
      <Dialog open={coursesDialogOpen} onOpenChange={setCoursesDialogOpen}>
        <DialogContent className="max-w-lg bg-surface border-border-subtle rounded-3xl p-7 text-ink-primary shadow-2xl">
          <DialogHeader>
            <DialogTitle className="font-headline-md text-2xl text-ink-primary">
              All subjects
            </DialogTitle>
            <DialogDescription className="font-body-md text-ink-secondary text-sm">
              Add subjects to your dashboard.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 my-3 max-h-80 overflow-y-auto pr-1">
            {allCurriculums.map((curr) => {
              const isEnrolled = enrolledCurriculums.some((e) => e.id === curr.id)
              return (
                <div
                  key={curr.id}
                  className="p-4 rounded-2xl bg-canvas border border-border-subtle flex items-center justify-between gap-3"
                >
                  <div>
                    <h5 className="font-label-md font-semibold text-ink-primary">
                      {curr.title}
                    </h5>
                    <p className="font-label-micro text-ink-muted text-xs mt-0.5">
                      {curr.category} • {curr.difficulty_level || 'advanced'}
                    </p>
                  </div>
                  {isEnrolled ? (
                    <span className="px-3 py-1 rounded-lg bg-secondary/10 text-secondary text-xs font-semibold">
                      Enrolled
                    </span>
                  ) : (
                    <button
                      onClick={async () => {
                        await enrollCurriculumAction(curr.id)
                        setCoursesDialogOpen(false)
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-primary text-white font-semibold text-xs font-medium hover:bg-accent-hover cursor-pointer"
                    >
                      Enroll
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <DialogFooter>
            <button
              onClick={() => setCoursesDialogOpen(false)}
              className="px-4 py-2 rounded-xl border border-border-subtle text-ink-primary font-label-md text-sm hover:bg-canvas cursor-pointer"
            >
              Done
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 6B. MODAL: SYLLABUS & DIVIDED CAPSULES DIALOG                             */}
      {/* ========================================================================= */}

      {/* ========================================================================= */}
      {/* 7. MOBILE DRAWER                                                          */}
      {/* ========================================================================= */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-ink-primary/20 backdrop-blur-xs z-50 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed left-0 top-0 bottom-0 h-[100dvh] w-72 max-w-[85vw] bg-canvas z-50 border-r border-border-subtle p-6 flex flex-col justify-between overflow-hidden transform transition-transform duration-300 md:hidden ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden">
          <div className="flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AnaxlyLogoMark className="h-8 w-8 shrink-0" />
              <span className="font-editorial text-2xl leading-none text-ink-primary">Anaxly</span>
            </div>
            <button
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden pr-1">
            <DashboardNav
              ariaLabel="Mobile navigation"
              activeId={activeNav}
              items={itemsBeforeAndTools.map((item) => ({
                ...item,
                onSelect: () => {
                  item.onSelect()
                  if (item.id !== 'tools') setMobileMenuOpen(false)
                },
              }))}
            />
            {renderToolsSubNav(() => setMobileMenuOpen(false))}
            <DashboardNav
              ariaLabel="Mobile secondary navigation"
              activeId={activeNav}
              items={itemsAfterTools.map((item) => ({
                ...item,
                onSelect: () => {
                  item.onSelect()
                  setMobileMenuOpen(false)
                },
              }))}
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-border-subtle pt-4">
          <Link
            href={`/dashboard/${user.id}/settings`}
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-xl">settings</span>
            <span>Settings</span>
          </Link>
        </div>
      </aside>

      {/* 10-Question Chapter quiz Modal */}
      {activeModule && quizModalOpen && (
        <MasteryQuizModal
          isOpen={quizModalOpen}
          onClose={() => setQuizModalOpen(false)}
          moduleId={activeModule.id}
          moduleTitle={activeModule.title}
          onCompleteSuccess={() => {
            router.refresh()
          }}
        />
      )}

    </div>
  )
}
