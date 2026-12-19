'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'motion/react'
import { DashCard, SectionHeader } from '../primitives'
import { VisualizationViewport } from '@/components/whiteboard/VisualizationViewport'
import type { VisualizationSceneType } from '@/components/whiteboard/scenes/sceneTypes'
import {
  CanonicalToolSlug,
  PersistedToolArtifact,
  STUDY_TOOLS_CATALOG,
  createToolArtifactId,
  getArtifactOpenHref,
  getPersistedToolArtifact,
  getToolDefinition,
  getToolHref,
  listPersistedToolArtifacts,
  savePersistedToolArtifact,
} from '@/lib/tools/toolsCatalog'
import { getCrashCourseDays } from '@/lib/schedule/crashCourseSchedule'
import { formatShortISTDate } from '@/lib/programAccess'
import {
  dispatchTokenBalanceSync,
  getToolTokenPricing,
} from '@/lib/tokens/tokenPricing'
import {
  fetchClientCached,
  invalidateClientCache,
  peekClientCache,
} from '@/lib/cache/clientApiCache'
import { TokenBalancePill } from '../tokens/TokenBalancePill'
import { AppSideNav } from '../AppSideNav'
import { AnimatedSelect } from '@/components/ui/AnimatedSelect'
import {
  drawSketchStrokesOnCanvas,
  PaperTheme,
  renderSketchToDataUrl,
  SketchPadAnalysis,
  SketchPadArtifactPayload,
  SketchTool,
  StrokeItem,
} from '@/lib/tools/sketchPadRenderer'
import { applyMermaidStepAnimation, isMermaidSyntax, nodesEdgesToMermaid, renderMermaidToSvg } from '@/lib/mermaidRenderer'


/** UI label for a subject key: catalog keys stay 'Maths', screens say 'Mathematics'. */
const subjectLabel = (s?: string | null) => (s && /^maths?$/i.test(s.trim()) ? 'Mathematics' : s || '')

export interface ToolChapterOption {
  id: string
  subject: string
  title: string
  moduleId?: string | null
  studentNotes?: string
  modules?: Array<{ title: string; summary?: string }>
}

interface ToolWorkspaceClientProps {
  userId: string
  toolSlug: CanonicalToolSlug
  generatedId?: string | null
  classLevel?: string | null
  stream?: string | null
  initialTokenBalance?: number | null
  chapterOptions: ToolChapterOption[]
  initialQuery?: Record<string, string | undefined>
  mainUnlocked?: boolean
  unlockComingSoon?: boolean
}

const btnPrimary =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2 disabled:opacity-50'
const btnGhost =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2 max-sm:px-3'

function subjectsCompatible(dbSubject: string, schedSubject: string): boolean {
  const a = dbSubject.toLowerCase()
  const b = schedSubject.toLowerCase()
  if (b.includes('math')) return a.includes('math') || a.includes('ganit')
  if (b === 'science') return a.includes('sci') || a.includes('phys') || a.includes('chem') || a.includes('bio')
  if (b.includes('phys')) return a.includes('phys') || a.includes('sci')
  if (b.includes('chem')) return a.includes('chem') || a.includes('sci')
  if (b.includes('bio')) return a.includes('bio') || a.includes('sci')
  return a.includes(b.slice(0, 4)) || b.includes(a.slice(0, 4))
}

function buildCrashCourseChapterCatalog(
  classLevel: string,
  dbOptions: ToolChapterOption[],
  stream?: string | null
): ToolChapterOption[] {
  const days = getCrashCourseDays(classLevel, stream)
  const seen = new Set<string>()
  const usedIds = new Set<string>()
  const list: ToolChapterOption[] = []

  for (const day of days) {
    for (const s of day.sessions) {
      const key = `${s.subject}::${s.chapterLabel}`
      if (seen.has(key)) continue
      seen.add(key)

      const schedChNum = s.chapterLabel.match(/ch(?:apter)?\s*0?(\d+)/i)?.[1] || null
      const schedTokens = s.chapterLabel
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !['the', 'and', 'for', 'part', 'session'].includes(w))

      let matchedDb: ToolChapterOption | undefined
      let bestMatchScore = 0
      for (const opt of dbOptions) {
        if (!subjectsCompatible(opt.subject || '', s.subject)) continue
        const optTitle = opt.title.toLowerCase()
        const optChNum = optTitle.match(/ch(?:apter)?\s*0?(\d+)/i)?.[1] || null
        let score = 0
        if (schedChNum && optChNum && schedChNum === optChNum) score += 8
        for (const tok of schedTokens) {
          if (optTitle.includes(tok)) score += 3
        }
        if (score > bestMatchScore) {
          bestMatchScore = score
          matchedDb = opt
        }
      }

      const sameSubjectFallback = dbOptions.find((opt) => subjectsCompatible(opt.subject || '', s.subject))
      const rawId = matchedDb?.id || `cc-${list.length + 1}`
      const uniqueId = usedIds.has(rawId) ? `${rawId}::cc-${list.length + 1}` : rawId
      usedIds.add(uniqueId)
      list.push({
        id: uniqueId,
        subject: s.subject,
        title: s.chapterLabel,
        moduleId: matchedDb?.moduleId || sameSubjectFallback?.moduleId || null,
        studentNotes: matchedDb?.studentNotes || '',
        modules: matchedDb?.modules || [],
      })
    }
  }

  for (const opt of dbOptions) {
    const key = `${opt.subject}::${opt.title}`
    if (!seen.has(key) && !usedIds.has(opt.id)) {
      seen.add(key)
      usedIds.add(opt.id)
      list.push(opt)
    }
  }
  return list
}

export function ToolWorkspaceClient({
  userId,
  toolSlug,
  generatedId = null,
  classLevel = 'Class 9',
  stream = null,
  initialTokenBalance = null,
  chapterOptions: rawChapterOptions,
  initialQuery = {},
  mainUnlocked = false,
  unlockComingSoon = false,
}: ToolWorkspaceClientProps) {
  const router = useRouter()
  const prefersReducedMotion = useReducedMotion()
  const tool = getToolDefinition(toolSlug)!
  const toolPricing = getToolTokenPricing(toolSlug)
  const mockScopeOptions = useMemo(() => buildMockScopeOptions(classLevel, stream), [classLevel, stream])
  const [mockScope, setMockScope] = useState<string>(() => {
    const day = initialQuery.day
      ? getCrashCourseDays(classLevel, stream).find((d) => String(d.dayNumber) === initialQuery.day)
      : null
    const match = day ? mockScopeOptions.find((o) => o.dayNumber === day.dayNumber) : null
    return (match || mockScopeOptions[0]).scope
  })

  const chapters = useMemo(
    () => buildCrashCourseChapterCatalog(classLevel || 'Class 9', rawChapterOptions, stream),
    [classLevel, rawChapterOptions, stream]
  )
  const subjects = useMemo(
    () => Array.from(new Set(chapters.map((c) => c.subject))),
    [chapters]
  )

  const initialSubject =
    (initialQuery.subject && subjects.find((s) => s.toLowerCase() === initialQuery.subject?.toLowerCase())) ||
    subjects[0] ||
    'Maths'

  const [selectedSubject, setSelectedSubject] = useState(initialSubject)
  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subject === selectedSubject),
    [chapters, selectedSubject]
  )
  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    const initialPool = chapters.filter((c) => c.subject === initialSubject)
    const pool = initialPool.length > 0 ? initialPool : chapters
    if (initialQuery.topic) {
      const q = initialQuery.topic.toLowerCase()
      const hit = pool.find((c) => q.includes(c.title.toLowerCase().slice(0, 16)) || c.title.toLowerCase().includes(q.slice(0, 16)))
      if (hit) return hit.id
    }
    return pool[0]?.id || chapters[0]?.id || 'cc-1'
  })

  useEffect(() => {
    if (!subjectChapters.some((c) => c.id === selectedChapterId) && subjectChapters[0]) {
      setSelectedChapterId(subjectChapters[0].id)
    }
  }, [subjectChapters, selectedChapterId])

  const activeChapter =
    chapters.find((c) => c.id === selectedChapterId) || subjectChapters[0] || chapters[0]

  const [savedList, setSavedList] = useState<PersistedToolArtifact[]>([])
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(generatedId)
  const [data, setData] = useState<any | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [insufficientTokensInfo, setInsufficientTokensInfo] = useState<{
    requiredTokens: number
    tokenBalance: number
    message: string
  } | null>(null)
  const sketchLaunchHandlerRef = useRef<(() => Promise<void>) | null>(null)

  // Tool-specific options
  const [navOpen, setNavOpen] = useState(false)
  const [chapterMissing, setChapterMissing] = useState(false)
  const [flowchartComplexity, setFlowchartComplexity] = useState<'simple' | 'medium' | 'detailed'>('medium')
  const [paperDifficulty, setPaperDifficulty] = useState<'Board Exam Mix' | 'Easy' | 'Medium' | 'Hard'>('Board Exam Mix')
  const [paperQuestionCount, setPaperQuestionCount] = useState(12)
  const [paperPattern, setPaperPattern] = useState<'balanced' | 'objective' | 'subjective' | 'case_study'>('balanced')
  const [paperTargetMarks, setPaperTargetMarks] = useState<number>(0)
  const [paperFocusTopic, setPaperFocusTopic] = useState('')
  const [selectedSavedChapterKey, setSelectedSavedChapterKey] = useState<string | null>(null)
  const [flashcardFocus, setFlashcardFocus] = useState('')
  const [flashcardDetailing, setFlashcardDetailing] = useState<'crisp' | 'standard' | 'deep'>('standard')
  const [flashcardCount, setFlashcardCount] = useState(12)
  const [quickCardDetailing, setQuickCardDetailing] = useState<'rapid' | 'standard' | 'deep'>('standard')
  const [quickCardCount, setQuickCardCount] = useState(12)
  const [pipelineStage, setPipelineStage] = useState(0)
  const [active3DPresetLabel, setActive3DPresetLabel] = useState<string | null>(
    initialQuery.preset || null
  )
  const [activeSketchPaper, setActiveSketchPaper] = useState<string>('grid')
  const [notifBadge, setNotifBadge] = useState<{ unreadCount: number; hasFocusDrop: boolean }>({
    unreadCount: 0,
    hasFocusDrop: false,
  })

  useEffect(() => {
    let cancelled = false
    const applyNotif = (j: any) => {
      if (cancelled || !j?.ok || !Array.isArray(j.items)) return
      let readSet = new Set<string>()
      try {
        const raw = window.localStorage.getItem(`anaxly_notif_read_${userId}`)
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
    }
    const cachedNotif = peekClientCache<any>(`notif:${userId}`)
    if (cachedNotif) applyNotif(cachedNotif)
    void fetchClientCached<any>({
      key: `notif:${userId}`,
      url: '/api/notifications',
      ttlMs: 45_000,
      validate: (j) => Boolean(j?.ok && Array.isArray(j.items)),
      onFresh: applyNotif,
    }).then((j) => {
      if (j) applyNotif(j)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  const refreshSavedList = useCallback((force = false) => {
    const localItems = listPersistedToolArtifacts(userId, toolSlug)
    const mergeRemote = (json: any) => {
      if (!json || !Array.isArray(json.artifacts)) return
      const byId = new Map<string, PersistedToolArtifact>()
      for (const item of localItems) byId.set(item.id, item)
      for (const dbItem of json.artifacts as PersistedToolArtifact[]) {
        byId.set(dbItem.id, dbItem)
        savePersistedToolArtifact(userId, dbItem)
      }
      setSavedList(
        Array.from(byId.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
      )
    }

    if (toolSlug === '3d-models' || toolSlug === 'mock-test' || toolSlug === 'last-minute-revision') {
      setSavedList(localItems)
      return
    }
    const cacheKey = `tools:slug:${userId}:${toolSlug}`
    const cached = !force ? peekClientCache<any>(cacheKey) : null
    if (cached) {
      mergeRemote(cached)
    } else {
      setSavedList(localItems)
    }
    void fetchClientCached<any>({
      key: cacheKey,
      url: `/api/tools/artifacts?toolSlug=${encodeURIComponent(toolSlug)}&limit=30`,
      ttlMs: 60_000,
      force,
      validate: (j) => Boolean(j && Array.isArray(j.artifacts)),
      onFresh: mergeRemote,
    }).then((json) => {
      if (json) mergeRemote(json)
    })
  }, [userId, toolSlug])

  const generateContent = useCallback(
    async (opts?: { forceNew?: boolean; customScope?: string }) => {
      if (
        toolSlug === '3d-models' ||
        toolSlug === 'sketch-pad' ||
        toolSlug === 'mock-test' ||
        toolSlug === 'last-minute-revision'
      ) {
        return
      }
      if (tool.requiresChapter && !activeChapter) {
        setChapterMissing(true)
        document.getElementById('tool-chapter-select')?.focus()
        return
      }
      setChapterMissing(false)
      setLoading(true)
      setError(null)
      setInsufficientTokensInfo(null)
      if (toolSlug === 'practice-paper') {
        setPipelineStage(1)
      }
      const stageTimer =
        toolSlug === 'practice-paper'
          ? setInterval(() => {
              setPipelineStage((s) => (s < 4 ? s + 1 : s))
            }, 450)
          : null

      try {
        const currentChapterTitle = opts?.customScope || activeChapter?.title || 'Core Chapter'
        const priorChapterItems = savedList.filter(
          (item) => (item.chapterTitle || '').trim().toLowerCase() === currentChapterTitle.trim().toLowerCase()
        )
        const excludeItems = priorChapterItems
          .flatMap((it) => {
            const p = it.payload || {}
            if (Array.isArray(p.cards)) return p.cards.slice(0, 8).map((c: any) => String(c.front || c.question || '').trim())
            if (Array.isArray(p.nodes)) return p.nodes.slice(0, 6).map((n: any) => String(n.label || '').trim())
            return []
          })
          .filter(Boolean)
          .slice(0, 20)

        const mappedQuestionTypes =
          toolSlug === 'practice-paper'
            ? paperPattern === 'objective'
              ? ['MCQ', 'Assertion-Reason', 'Case-Based']
              : paperPattern === 'subjective'
              ? ['VSA', 'SA', 'LA']
              : paperPattern === 'case_study'
              ? ['Case-Based', 'SA', 'MCQ']
              : ['MCQ', 'Assertion-Reason', 'VSA', 'SA', 'LA', 'Case-Based']
            : undefined

        const res = await fetch('/api/tools/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tool: toolSlug,
            subject: selectedSubject,
            chapterTitle: currentChapterTitle,
            classLevel: classLevel || 'Class 9',
            studentNotes: activeChapter?.studentNotes || '',
            modules: activeChapter?.modules || [],
            complexity: toolSlug === 'chapter-flowcharts' ? flowchartComplexity : undefined,
            detailing:
              toolSlug === 'flashcards'
                ? flashcardDetailing
                : toolSlug === 'quick-practice-cards'
                ? quickCardDetailing
                : undefined,
            difficulty: toolSlug === 'practice-paper' ? paperDifficulty : undefined,
            focusTopic:
              toolSlug === 'flashcards'
                ? flashcardFocus.trim()
                : toolSlug === 'practice-paper'
                ? paperFocusTopic.trim()
                : undefined,
            cardCount:
              toolSlug === 'flashcards'
                ? flashcardCount
                : toolSlug === 'quick-practice-cards'
                ? quickCardCount
                : undefined,
            variationSeed: opts?.forceNew ? `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : undefined,
            excludeItems: excludeItems.length > 0 ? excludeItems : undefined,
            questionCount: paperQuestionCount,
            questionTypes: mappedQuestionTypes,
            paperPattern: toolSlug === 'practice-paper' ? paperPattern : undefined,
            targetMarks: toolSlug === 'practice-paper' && paperTargetMarks > 0 ? paperTargetMarks : undefined,
          }),
        })
        const json = await res.json()
        if (typeof json?.tokenBalance === 'number') {
          dispatchTokenBalanceSync(json.tokenBalance)
        }
        if (res.status === 402 || json?.code === 'INSUFFICIENT_TOKENS') {
          setInsufficientTokensInfo({
            requiredTokens: Number(json.requiredTokens || toolPricing.generateTokens),
            tokenBalance: Number(json.tokenBalance ?? 0),
            message: json.error || 'Not enough study tokens to generate this artifact.',
          })
          return
        }
        if (!res.ok || !json.success) {
          throw new Error(json.error || 'Could not generate study content.')
        }
        if (toolSlug === 'practice-paper') setPipelineStage(5)

        const payload = json.data
        const newId = json.artifactId || createToolArtifactId(toolSlug.slice(0, 4))
        const setNameFromPayload = payload?.setName ? ` — ${payload.setName}` : ''
        const artifact: PersistedToolArtifact = {
          id: newId,
          toolSlug,
          title: `${subjectLabel(selectedSubject)}: ${(opts?.customScope || activeChapter?.title || tool.shortLabel).slice(0, 48)}${setNameFromPayload}`,
          chapterTitle: activeChapter?.title,
          subject: selectedSubject,
          createdAt: new Date().toISOString(),
          payload,
        }
        savePersistedToolArtifact(userId, artifact)
        invalidateClientCache('tools:')
        invalidateClientCache('practice:artifacts:')
        setData(payload)
        setActiveArtifactId(newId)
        setSelectedSavedChapterKey(null)
        refreshSavedList(true)
      } catch (err: any) {
        setError(err?.message || 'Unable to generate right now. Try again.')
      } finally {
        if (stageTimer) clearInterval(stageTimer)
        setLoading(false)
      }
    },
    [
      toolSlug,
      tool.requiresChapter,
      tool.shortLabel,
      toolPricing.generateTokens,
      selectedSubject,
      activeChapter,
      classLevel,
      flowchartComplexity,
      flashcardFocus,
      flashcardDetailing,
      flashcardCount,
      quickCardDetailing,
      quickCardCount,
      paperDifficulty,
      paperQuestionCount,
      paperPattern,
      paperTargetMarks,
      paperFocusTopic,
      savedList,
      userId,
      refreshSavedList,
    ]
  )

  // Show a saved run and point the subject/chapter pickers at the chapter it was made for,
  // so the controls never disagree with the content on screen.
  const openSavedArtifact = useCallback(
    (item: PersistedToolArtifact) => {
      setData(item.payload)
      setActiveArtifactId(item.id)
      const ch = item.chapterTitle ? chapters.find((c) => c.title === item.chapterTitle) : null
      if (ch) {
        setSelectedSubject(ch.subject)
        setSelectedChapterId(ch.id)
      }
    },
    [chapters]
  )

  // Hydrate persisted artifact if `generatedId` is in URL or latest saved run exists — never auto-spend tokens on mount
  const didInitRef = useRef(false)
  useEffect(() => {
    refreshSavedList()
    if (didInitRef.current) return
    didInitRef.current = true
    if (generatedId) {
      const existing = getPersistedToolArtifact(userId, toolSlug, generatedId)
      if (existing) {
        openSavedArtifact(existing)
        if (toolSlug === 'practice-paper') setPipelineStage(5)
        return
      }
    }
    // Never auto-open a previously saved run on mount — user clicks a saved card or clicks Generate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generatedId, userId, toolSlug, refreshSavedList])

  const buildLiveTutorHref = useCallback(
    (extra?: {
      moduleId?: string | null
      topic?: string | null
      artifactId?: string | null
      preset?: string | null
      pyqQuestion?: string | null
    }) => {
      const targetModId =
        toolSlug === 'last-minute-revision'
          ? extra?.moduleId !== undefined
            ? extra.moduleId
            : activeChapter?.moduleId
          : `tool-${toolSlug}`
      const base = `/dashboard/${userId}/class/${targetModId || `tool-${toolSlug}`}`
      const sp = new URLSearchParams()
      sp.set('tool', toolSlug)
      const resolvedArtId = extra?.artifactId !== undefined ? extra.artifactId : activeArtifactId
      if (resolvedArtId) sp.set('artifactId', resolvedArtId)

      const resolvedTopic =
        extra?.topic ||
        (toolSlug === '3d-models'
          ? active3DPresetLabel || data?.label || '3D Solid Geometry'
          : toolSlug === 'sketch-pad'
          ? data?.title || 'Visual Sketch & Geometry Canvas'
          : !tool.requiresChapter
          ? data?.scope || data?.examTitle || data?.chapterTitle || tool.title
          : activeChapter?.title || data?.chapterTitle)

      if (resolvedTopic) sp.set('topic', resolvedTopic)
      const resolvedSubject =
        toolSlug === '3d-models'
          ? 'Mathematics'
          : tool.requiresChapter
          ? selectedSubject
          : data?.subject || selectedSubject
      if (resolvedSubject) sp.set('subject', resolvedSubject)

      const resolvedPreset =
        extra?.preset ||
        (toolSlug === '3d-models'
          ? active3DPresetLabel || data?.label || null
          : toolSlug === 'sketch-pad'
          ? activeSketchPaper
          : null)
      if (resolvedPreset) sp.set('preset', resolvedPreset)
      if (extra?.pyqQuestion) sp.set('pyqQuestion', extra.pyqQuestion)
      return `${base}?${sp.toString()}`
    },
    [
      userId,
      toolSlug,
      tool.requiresChapter,
      tool.title,
      activeChapter?.moduleId,
      activeChapter?.title,
      activeArtifactId,
      active3DPresetLabel,
      activeSketchPaper,
      data?.chapterTitle,
      data?.scope,
      data?.examTitle,
      data?.label,
      data?.title,
      data?.subject,
      selectedSubject,
    ]
  )

  return (
    <div className="min-h-screen bg-canvas botanical-pattern text-ink-primary">
      <AppSideNav userId={userId} activeId="tools" mobileOpen={navOpen} onMobileClose={() => setNavOpen(false)} mainUnlocked={mainUnlocked} unlockComingSoon={unlockComingSoon} />
      <div className="md:pl-64">
      {/* Top Tool Bar */}
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-canvas/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-nowrap items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-8 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm md:hidden"
            >
              <span aria-hidden="true" className="material-symbols-outlined">menu</span>
            </button>
            <Link
              href={`/dashboard/${userId}/tools`}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition-[background-color,color,border-color,transform] hover:border-border-strong hover:bg-canvas-soft hover:text-ink-primary active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              aria-label="Back to tools"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-xl">arrow_back</span>
            </Link>
            <div className="min-w-0">
              <h1 className="truncate font-editorial text-lg leading-tight text-ink-primary sm:text-2xl">
                {tool.title}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <TokenBalancePill userId={userId} initialBalance={initialTokenBalance} />
            <Link
              href={`/dashboard/${userId}/notifications`}
              aria-label={
                notifBadge.unreadCount > 0
                  ? `Notifications, ${notifBadge.unreadCount} unread`
                  : 'Notifications'
              }
              className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-xl">notifications</span>
              {notifBadge.unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-canvas ${
                    notifBadge.hasFocusDrop ? 'bg-red-600' : 'bg-primary'
                  }`}
                />
              )}
            </Link>
            {/* Exam & sketch/coming-soon tools do not show header Explain live */}
            {toolSlug === 'sketch-pad' || toolSlug === 'practice-paper' || toolSlug === 'mock-test' || tool.comingSoon ? null : (
              <Link
                href={buildLiveTutorHref()}
                aria-label="Explain live"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border-subtle bg-surface px-2.5 text-sm font-medium text-ink-primary transition-[background-color,border-color,transform] hover:border-border-strong hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm sm:px-3.5"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg text-primary">record_voice_over</span>
                <span className="hidden sm:inline">Explain live</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 overflow-x-clip px-3 py-5 sm:space-y-6 sm:px-8 sm:py-7">
        {/* Chapter & Subject Controls Bar (for chapter-driven tools) */}
        {tool.requiresChapter && (
          <DashCard size="sm" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
            <div className="grid w-full grid-cols-1 gap-3 sm:flex sm:flex-1 sm:flex-wrap sm:items-end sm:gap-4">
              <div className="w-full space-y-1 sm:w-auto">
                <label htmlFor="tool-subject-select" className="block text-xs font-medium text-ink-secondary">
                  Subject
                </label>
                <AnimatedSelect
                  id="tool-subject-select"
                  value={selectedSubject}
                  onChange={setSelectedSubject}
                  className="w-full sm:w-auto sm:min-w-[155px]"
                  options={subjects.map((s) => ({ value: s, label: subjectLabel(s) }))}
                />
              </div>

              <div className="min-w-0 space-y-1 sm:min-w-[260px] sm:flex-1">
                <label htmlFor="tool-chapter-select" className="block text-xs font-medium text-ink-secondary">
                  Selected chapter
                </label>
                <AnimatedSelect
                  id="tool-chapter-select"
                  value={selectedChapterId}
                  onChange={(val) => {
                    setSelectedChapterId(val)
                    setChapterMissing(false)
                  }}
                  aria-invalid={chapterMissing || undefined}
                  aria-describedby={chapterMissing ? 'tool-chapter-error' : undefined}
                  placeholder="No chapters available for this subject"
                  options={subjectChapters.map((ch) => ({ value: ch.id, label: ch.title }))}
                />
                {chapterMissing && (
                  <p id="tool-chapter-error" className="text-xs text-destructive">
                    Pick a chapter first: the {tool.shortLabel.toLowerCase()} is built from it.
                  </p>
                )}
              </div>

              {toolSlug === 'chapter-flowcharts' && (
                <div className="w-full space-y-1 sm:w-auto">
                  <label htmlFor="fc-complexity-select" className="block text-xs font-medium text-ink-secondary">
                    Flowchart complexity
                  </label>
                  <AnimatedSelect
                    id="fc-complexity-select"
                    value={flowchartComplexity}
                    onChange={(v) => setFlowchartComplexity(v as any)}
                    className="w-full sm:w-auto sm:min-w-[210px]"
                    options={[
                      { value: 'simple', label: 'Simple (core backbone)' },
                      { value: 'medium', label: 'Medium (balanced board)' },
                      { value: 'detailed', label: 'Detailed (all subtopics & formulas)' },
                    ]}
                  />
                </div>
              )}

              {toolSlug === 'practice-paper' && (
                <>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="pp-difficulty-select" className="block text-xs font-medium text-ink-secondary">
                      Difficulty
                    </label>
                    <AnimatedSelect
                      id="pp-difficulty-select"
                      value={paperDifficulty}
                      onChange={(v) => setPaperDifficulty(v as any)}
                      className="w-full sm:w-auto sm:min-w-[175px]"
                      options={[
                        { value: 'Board Exam Mix', label: 'Board exam mix' },
                        { value: 'Easy', label: 'Easy (foundational)' },
                        { value: 'Medium', label: 'Medium (standard CBSE)' },
                        { value: 'Hard', label: 'Hard (competency & HOTS)' },
                      ]}
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="pp-pattern-select" className="block text-xs font-medium text-ink-secondary">
                      Paper pattern
                    </label>
                    <AnimatedSelect
                      id="pp-pattern-select"
                      value={paperPattern}
                      onChange={(v) => setPaperPattern(v as any)}
                      className="w-full sm:w-auto sm:min-w-[200px]"
                      options={[
                        { value: 'balanced', label: 'Balanced CBSE (All sections)' },
                        { value: 'objective', label: 'MCQs + Assertion-Reason' },
                        { value: 'subjective', label: 'Subjective & Numericals (2m–5m)' },
                        { value: 'case_study', label: 'Case-Based & Competency' },
                      ]}
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="pp-count-select" className="block text-xs font-medium text-ink-secondary">
                      Questions
                    </label>
                    <AnimatedSelect
                      id="pp-count-select"
                      value={String(paperQuestionCount)}
                      onChange={(v) => setPaperQuestionCount(Number(v))}
                      className="w-full sm:w-auto sm:min-w-[130px]"
                      options={[6, 10, 12, 16, 20, 25, 30].map((n) => ({ value: String(n), label: `${n} questions` }))}
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="pp-marks-select" className="block text-xs font-medium text-ink-secondary">
                      Target marks
                    </label>
                    <AnimatedSelect
                      id="pp-marks-select"
                      value={String(paperTargetMarks)}
                      onChange={(v) => setPaperTargetMarks(Number(v))}
                      className="w-full sm:w-auto sm:min-w-[135px]"
                      options={[
                        { value: '0', label: 'Auto (by mix)' },
                        { value: '20', label: '20 marks' },
                        { value: '30', label: '30 marks' },
                        { value: '40', label: '40 marks' },
                        { value: '60', label: '60 marks' },
                        { value: '80', label: '80 marks' },
                      ]}
                    />
                  </div>
                  <div className="min-w-0 space-y-1 sm:min-w-[220px] sm:flex-1">
                    <label htmlFor="pp-focus-input" className="block text-xs font-medium text-ink-secondary">
                      Custom focus or instructions (optional)
                    </label>
                    <input
                      id="pp-focus-input"
                      type="text"
                      value={paperFocusTopic}
                      onChange={(e) => setPaperFocusTopic(e.target.value)}
                      placeholder="e.g. More NCERT Ex proofs, numericals, word problems..."
                      className="h-10 w-full rounded-lg border border-border-subtle bg-canvas px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                    />
                  </div>
                </>
              )}

              {toolSlug === 'flashcards' && (
                <>
                  <div className="min-w-0 space-y-1 sm:min-w-[180px] sm:flex-1">
                    <label htmlFor="fc-focus-input" className="block text-xs font-medium text-ink-secondary">
                      Custom deck focus (optional)
                    </label>
                    <input
                      id="fc-focus-input"
                      type="text"
                      value={flashcardFocus}
                      onChange={(e) => setFlashcardFocus(e.target.value)}
                      placeholder="All modules · or formulas, theorems, traps"
                      className="h-10 w-full rounded-lg border border-border-subtle bg-canvas px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="fc-detail-select" className="block text-xs font-medium text-ink-secondary">
                      Detailing
                    </label>
                    <AnimatedSelect
                      id="fc-detail-select"
                      value={flashcardDetailing}
                      onChange={(v) => setFlashcardDetailing(v as any)}
                      className="w-full sm:w-auto sm:min-w-[180px]"
                      options={[
                        { value: 'crisp', label: 'Crisp (1-line recall)' },
                        { value: 'standard', label: 'Standard (balanced)' },
                        { value: 'deep', label: 'Deep (proofs & conditions)' },
                      ]}
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="fc-count-select" className="block text-xs font-medium text-ink-secondary">
                      Number of cards
                    </label>
                    <AnimatedSelect
                      id="fc-count-select"
                      value={String(flashcardCount)}
                      onChange={(v) => setFlashcardCount(Number(v))}
                      className="w-full sm:w-auto sm:min-w-[120px]"
                      options={[8, 12, 16, 20, 25].map((n) => ({ value: String(n), label: `${n} cards` }))}
                    />
                  </div>
                </>
              )}

              {toolSlug === 'quick-practice-cards' && (
                <>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="qp-detail-select" className="block text-xs font-medium text-ink-secondary">
                      Detailing
                    </label>
                    <AnimatedSelect
                      id="qp-detail-select"
                      value={quickCardDetailing}
                      onChange={(v) => setQuickCardDetailing(v as any)}
                      className="w-full sm:w-auto sm:min-w-[190px]"
                      options={[
                        { value: 'rapid', label: 'Rapid (1m & traps)' },
                        { value: 'standard', label: 'Standard (2m & concepts)' },
                        { value: 'deep', label: 'Deep (numericals & steps)' },
                      ]}
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-auto">
                    <label htmlFor="qp-count-select" className="block text-xs font-medium text-ink-secondary">
                      Number of cards
                    </label>
                    <AnimatedSelect
                      id="qp-count-select"
                      value={String(quickCardCount)}
                      onChange={(v) => setQuickCardCount(Number(v))}
                      className="w-full sm:w-auto sm:min-w-[130px]"
                      options={[8, 12, 16, 20].map((n) => ({ value: String(n), label: `${n} questions` }))}
                    />
                  </div>
                </>
              )}
            </div>

            {toolSlug === 'last-minute-revision' ? (
              <Link href={buildLiveTutorHref({ artifactId: null })} className={`${btnPrimary} w-full sm:w-auto sm:shrink-0`}>
                <span aria-hidden="true" className="material-symbols-outlined text-lg">bolt</span>
                <span>Start rapid revision in classroom</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => void generateContent({ forceNew: true })}
                className={`${btnPrimary} w-full sm:w-auto sm:shrink-0`}
              >
                <span
                  aria-hidden="true"
                  className={`material-symbols-outlined text-lg ${loading ? 'animate-spin' : ''}`}
                >
                  {loading ? 'progress_activity' : data ? 'refresh' : 'auto_awesome'}
                </span>
                <span>
                  {loading
                    ? 'Generating…'
                    : data
                    ? toolPricing.generateTokens > 0
                      ? `New · ${toolPricing.generateTokens} ${toolPricing.generateTokens === 1 ? 'token' : 'tokens'}`
                      : 'New for chapter'
                    : toolPricing.generateTokens > 0
                    ? `Generate · ${toolPricing.generateTokens} ${toolPricing.generateTokens === 1 ? 'token' : 'tokens'}`
                    : 'Generate'}
                </span>
              </button>
            )}
          </DashCard>
        )}

        {loading && (
          <DashCard
            size="md"
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-4 border-primary/25 bg-accent-primary-soft/45"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
                <span aria-hidden="true" className="material-symbols-outlined animate-spin text-xl">
                  progress_activity
                </span>
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-ink-primary">
                  Generating {tool.shortLabel.toLowerCase()} for{' '}
                  {activeChapter?.title || subjectLabel(selectedSubject)}…
                </p>
                <p className="text-xs text-ink-secondary">
                  {toolSlug === 'practice-paper'
                    ? PAPER_STAGES[Math.max(0, Math.min(PAPER_STAGES.length - 1, pipelineStage - 1))]
                    : 'Pulling NCERT chapter context and preparing your study set.'}
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-primary">Please wait</span>
          </DashCard>
        )}

        {/* Saved Generated Cards Grid grouped cleanly by Chapter -> Card Set Name */}
        {savedList.length > 0 &&
          (toolSlug === 'chapter-flowcharts' ||
            toolSlug === 'practice-paper' ||
            toolSlug === 'flashcards' ||
            toolSlug === 'quick-practice-cards') && (() => {
            const chapterGroups = new Map<
              string,
              { key: string; chapterTitle: string; subject: string; items: PersistedToolArtifact[] }
            >()
            for (const item of savedList) {
              const p = item.payload || {}
              const chName = (item.chapterTitle || p.chapterTitle || item.title.replace(/^[^:]+:\s*/, '').replace(/\s+[—-]\s+(?:Set|Map|Paper)\s*#\d+.*$/i, '')).trim() || 'Core Chapter'
              const subjName = subjectLabel(item.subject || p.subject || selectedSubject)
              const gKey = `${subjName.toLowerCase()}::${chName.toLowerCase()}`
              const existing = chapterGroups.get(gKey)
              if (existing) {
                existing.items.push(item)
              } else {
                chapterGroups.set(gKey, { key: gKey, chapterTitle: chName, subject: subjName, items: [item] })
              }
            }
            const groupList = Array.from(chapterGroups.values())
            const expandedGroup = selectedSavedChapterKey
              ? groupList.find((g) => g.key === selectedSavedChapterKey) || null
              : null

            const setNoun =
              toolSlug === 'chapter-flowcharts'
                ? 'flowcharts'
                : toolSlug === 'practice-paper'
                ? 'practice papers'
                : toolSlug === 'quick-practice-cards'
                ? 'practice sets'
                : 'card decks'

            return (
              <section aria-labelledby="saved-artifacts-heading" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {expandedGroup && (
                      <button
                        type="button"
                        onClick={() => setSelectedSavedChapterKey(null)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_back</span>
                        <span>Chapters</span>
                      </button>
                    )}
                    <h2 id="saved-artifacts-heading" className="font-editorial text-lg text-ink-primary">
                      {expandedGroup
                        ? `${expandedGroup.chapterTitle} · ${expandedGroup.items.length} saved ${setNoun}`
                        : `Your saved ${tool.shortLabel.toLowerCase()} (${groupList.length} ${groupList.length === 1 ? 'chapter' : 'chapters'})`}
                    </h2>
                  </div>
                  <span className="text-xs text-ink-muted">
                    {expandedGroup
                      ? 'Click any set card below to open full view'
                      : 'Click a chapter to browse its saved sets or open'}
                  </span>
                </div>

                {!expandedGroup ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {groupList.slice(0, 9).map((group) => {
                      const newest = group.items[0]
                      const p = newest.payload || {}
                      const count = group.items.length
                      const singleHref = getArtifactOpenHref(userId, toolSlug, newest.id)
                      const metaLine =
                        count > 1
                          ? `${count} saved ${setNoun} · Latest ${new Date(newest.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                          : toolSlug === 'chapter-flowcharts'
                          ? `${p.complexity || 'medium'} detail · ${Array.isArray(p.nodes) ? p.nodes.length : 0} nodes`
                          : toolSlug === 'practice-paper'
                          ? `${p.total_marks || p.totalMarks || 40} marks · Untimed NCERT paper`
                          : `${Array.isArray(p.cards) ? p.cards.length : 0} cards · ${p.detailing || 'standard'}`

                      const cardInner = (
                        <>
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                              <span className="font-medium text-secondary">{group.subject}</span>
                              {count > 1 ? (
                                <span className="rounded-full bg-accent-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                                  {count} sets
                                </span>
                              ) : (
                                <span className="tabular-nums">
                                  {new Date(newest.createdAt).toLocaleDateString('en-IN', {
                                    day: 'numeric',
                                    month: 'short',
                                  })}
                                </span>
                              )}
                            </div>
                            <h3 className="line-clamp-2 font-editorial text-base text-ink-primary group-hover:text-primary">
                              {group.chapterTitle}
                            </h3>
                            <p className="text-xs text-ink-secondary">{metaLine}</p>
                          </div>
                          <div className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs font-semibold text-primary">
                            <span>
                              {count > 1
                                ? `View ${count} ${setNoun}`
                                : toolSlug === 'chapter-flowcharts'
                                ? 'Open full screen'
                                : toolSlug === 'practice-paper'
                                ? 'Open untimed exam'
                                : 'Open study cards'}
                            </span>
                            <span aria-hidden="true" className="material-symbols-outlined text-base transition-transform group-hover:translate-x-0.5">
                              arrow_forward
                            </span>
                          </div>
                        </>
                      )

                      return count > 1 ? (
                        <button
                          key={group.key}
                          type="button"
                          onClick={() => setSelectedSavedChapterKey(group.key)}
                          className="group flex w-full cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-5 text-left shadow-xs transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          {cardInner}
                        </button>
                      ) : (
                        <Link
                          key={group.key}
                          href={singleHref}
                          className="group flex flex-col justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          {cardInner}
                        </Link>
                      )
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {expandedGroup.items.map((item, idx) => {
                      const openHref = getArtifactOpenHref(userId, toolSlug, item.id)
                      const p = item.payload || {}
                      const displaySetNum = p.setNumber || expandedGroup.items.length - idx
                      const cardSetName =
                        p.setName ||
                        (toolSlug === 'chapter-flowcharts'
                          ? `Map #${displaySetNum} · ${p.complexity || 'medium'} (${Array.isArray(p.nodes) ? p.nodes.length : 0} nodes)`
                          : toolSlug === 'practice-paper'
                          ? `Paper #${displaySetNum} · ${p.difficulty || 'Board Mix'} (${p.total_marks || p.totalMarks || 40}m)`
                          : `Deck #${displaySetNum} · ${p.detailing || 'standard'} (${Array.isArray(p.cards) ? p.cards.length : 0} ${toolSlug === 'quick-practice-cards' ? 'Qs' : 'cards'})`)
                      const previewSample =
                        toolSlug === 'chapter-flowcharts'
                          ? p.summary || p.nodes?.[0]?.label || 'Full chapter visual map'
                          : toolSlug === 'practice-paper'
                          ? `${p.question_count || 12} NCERT questions`
                          : p.cards?.[0]?.front || p.cards?.[0]?.question || 'Active-recall study set'

                      return (
                        <Link
                          key={item.id}
                          href={openHref}
                          className="group flex flex-col justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                              <span className="font-medium text-secondary">{expandedGroup.chapterTitle.slice(0, 32)}</span>
                              <span className="tabular-nums">
                                {new Date(item.createdAt).toLocaleString('en-IN', {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <h3 className="font-editorial text-base text-ink-primary group-hover:text-primary">
                              {cardSetName}
                            </h3>
                            <p className="line-clamp-2 text-xs text-ink-secondary">{previewSample}</p>
                          </div>
                          <div className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs font-semibold text-primary">
                            <span>
                              {toolSlug === 'chapter-flowcharts'
                                ? 'Open flowchart'
                                : toolSlug === 'practice-paper'
                                ? 'Open practice paper'
                                : 'Open study cards'}
                            </span>
                            <span aria-hidden="true" className="material-symbols-outlined text-base transition-transform group-hover:translate-x-0.5">
                              arrow_forward
                            </span>
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })()}

        {insufficientTokensInfo && (
          <DashCard tone="soft" size="sm" className="flex flex-wrap items-center justify-between gap-3 border-accent-warm-border bg-accent-warm-soft" role="alert">
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold text-ink-primary">{insufficientTokensInfo.message}</p>
              <p className="text-xs text-ink-secondary tabular-nums">
                Required: {insufficientTokensInfo.requiredTokens} tokens · Current balance: {insufficientTokensInfo.tokenBalance} tokens
              </p>
            </div>
            <Link
              href={`/dashboard/${userId}/tokens`}
              className={btnPrimary}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">toll</span>
              <span>Buy tokens</span>
            </Link>
          </DashCard>
        )}

        {error && (
          <DashCard tone="soft" size="sm" className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 text-sm text-destructive" role="alert">
            <span>{error} Your settings are kept.</span>
            <button type="button" onClick={() => generateContent({ forceNew: true })} className={btnGhost}>
              Try again
            </button>
          </DashCard>
        )}

        {/* Mock Test State */}
        {toolSlug === 'mock-test' && (
          <DashCard size="lg" className="space-y-4">
            {unlockComingSoon ? (
              <>
                <div className="inline-flex items-center gap-2 rounded-md border border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] px-3 py-1 text-xs font-semibold text-[var(--tone-sage-ink)]">
                  <span aria-hidden="true" className="material-symbols-outlined text-base">verified</span>
                  <span>Unlocked · Weekly &amp; 3-hr Mock Exams</span>
                </div>
                <h2 className="font-editorial text-2xl text-ink-primary">
                  3-hour full syllabus &amp; weekly mock examinations
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
                  All scheduled weekly combined tests and the 3-hour final mock examination are unlocked on your account in Practice.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link href={`/dashboard/${userId}/practice`} className={btnPrimary}>
                    <span>Open 3-hr &amp; weekly mock exams</span>
                  </Link>
                  <Link href={`/dashboard/${userId}/tool/practice-paper`} className={btnGhost}>
                    <span>Generate chapter practice paper</span>
                  </Link>
                </div>
              </>
            ) : (
              <>
                <div className="inline-flex items-center gap-2 rounded-md border border-border-subtle bg-canvas-soft px-3 py-1 text-xs font-semibold text-ink-secondary">
                  <span aria-hidden="true" className="material-symbols-outlined text-base text-primary">schedule</span>
                  <span>Coming soon</span>
                </div>
                <h2 className="font-editorial text-2xl text-ink-primary">
                  3-hour full syllabus mock examination
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
                  Full 80-mark board mock examinations are being finalized and will unlock on schedule. Meanwhile, try chapter practice papers, flowcharts, flash cards, or rapid classroom revision.
                </p>
                <div>
                  <Link href={`/dashboard/${userId}/tools`} className={btnPrimary}>
                    <span>Explore available tools</span>
                  </Link>
                </div>
              </>
            )}
          </DashCard>
        )}

        {/* Last Minute Revision Direct Live Classroom Launch Card */}
        {toolSlug === 'last-minute-revision' && (
          <DashCard size="lg" className="flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <h2 className="font-editorial text-2xl text-ink-primary">
                Rapid revision in live classroom
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary">
                Opens the exact Crash Course module for{' '}
                <strong className="text-ink-primary">
                  {subjectLabel(selectedSubject)} — {activeChapter?.title || 'your selected chapter'}
                </strong>{' '}
                and instructs your live tutor to teach at fastest rapid-revision pace on the chalkboard.
              </p>
            </div>
            <Link href={buildLiveTutorHref({ artifactId: null })} className={btnPrimary}>
              <span aria-hidden="true" className="material-symbols-outlined text-lg">record_voice_over</span>
              <span>Start fast live revision</span>
            </Link>
          </DashCard>
        )}

        {/* Ready-to-Generate State (shown only when there are no saved sets yet) */}
        {!loading &&
          !data &&
          savedList.length === 0 &&
          toolSlug !== '3d-models' &&
          toolSlug !== 'sketch-pad' &&
          toolSlug !== 'mock-test' &&
          toolSlug !== 'last-minute-revision' && (
          <DashCard size="lg" className="flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <h2 className="font-editorial text-2xl text-ink-primary">
                Ready to build your {tool.shortLabel.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())}
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {tool.description}{' '}
                {tool.requiresChapter && activeChapter
                  ? `Selected: ${subjectLabel(selectedSubject)} — ${activeChapter.title}.`
                  : ''}
              </p>
              <p className="text-xs text-ink-muted">
                Costs {toolPricing.generateTokens} {toolPricing.generateTokens === 1 ? 'token' : 'tokens'} per run ·{' '}
                <Link href={`/dashboard/${userId}/tokens`} className="font-medium text-primary hover:underline">
                  Token pricing
                </Link>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void generateContent({ forceNew: true })}
                className={btnPrimary}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
                <span>
                  Generate now · {toolPricing.generateTokens}{' '}
                  {toolPricing.generateTokens === 1 ? 'token' : 'tokens'}
                </span>
              </button>
            </div>
          </DashCard>
        )}

        {/* Render Active Tool Body */}
        {toolSlug === 'chapter-flowcharts' && (
          <ChapterFlowchartStudio
            userId={userId}
            moduleId={activeChapter?.moduleId || null}
            artifactId={activeArtifactId}
            subject={selectedSubject}
            data={data}
            loading={loading}
          />
        )}

        {toolSlug === 'practice-paper' && (
          <PracticePaperPipelineStudio
            userId={userId}
            artifactId={activeArtifactId}
            data={data}
            loading={loading}
            pipelineStage={pipelineStage}
          />
        )}

        {toolSlug === '3d-models' && (
          <Interactive3DModelsStudio
            userId={userId}
            generatedId={generatedId}
            initialPresetLabel={data?.label || active3DPresetLabel}
            onSelectPreset={(preset) => {
              setActive3DPresetLabel(preset.label)
              // One rolling 3D run per student (the live class reads it to know the shape);
              // a fresh id per page visit piled up identical "saved runs".
              const id =
                activeArtifactId ||
                listPersistedToolArtifacts(userId, '3d-models')[0]?.id ||
                createToolArtifactId('3dmo')
              savePersistedToolArtifact(userId, {
                id,
                toolSlug: '3d-models',
                title: preset.label,
                chapterTitle: preset.label,
                subject: 'Mathematics',
                createdAt: new Date().toISOString(),
                payload: preset,
              })
              invalidateClientCache('tools:')
              setActiveArtifactId(id)
            }}
          />
        )}

        {toolSlug === 'flashcards' && (
          <FlashcardsDeckStudio
            data={data}
            loading={loading}
            prefersReducedMotion={Boolean(prefersReducedMotion)}
          />
        )}

        {toolSlug === 'quick-practice-cards' && (
          <QuickPracticeSprintStudio data={data} loading={loading} artifactId={activeArtifactId} />
        )}

        {toolSlug === 'sketch-pad' && (
          <SketchPadStudio
            userId={userId}
            generatedId={generatedId}
            initialSubject={selectedSubject}
            onSubjectChange={(subj) => setSelectedSubject(subj)}
            onPaperChange={(p) => setActiveSketchPaper(p)}
            onSavedArtifact={(id) => setActiveArtifactId(id)}
            onRegisterLaunch={(fn) => {
              sketchLaunchHandlerRef.current = fn
            }}
            onBuildLiveHref={(extra) => buildLiveTutorHref(extra)}
            onInsufficientTokens={(info) => setInsufficientTokensInfo(info)}
          />
        )}

        {toolSlug === 'last-minute-revision' && (
          <LastMinuteRevisionStudio
            userId={userId}
            classLevel={classLevel || 'Class 9'}
            moduleId={activeChapter?.moduleId || null}
            artifactId={activeArtifactId}
            subject={selectedSubject}
            data={data}
            loading={loading}
          />
        )}
      </main>
      </div>
    </div>
  )
}

/* ============================================================================
 * 1. 3-HOUR MOCK TEST ARENA
 * ============================================================================ */
type MockScopeOption = { scope: string; label: string; detail: string; dayNumber?: number }

function buildMockScopeOptions(classLevel?: string | null, stream?: string | null): MockScopeOption[] {
  const mocks = getCrashCourseDays(classLevel || 'Class 9', stream).filter((d) => d.type === 'mock')
  return [
    {
      scope: 'Full 45-Day Crash Course Syllabus',
      label: 'Full syllabus',
      detail: 'All crash course chapters · 80 marks',
    },
    ...mocks.map((m, idx) => ({
      scope: `Sunday Mock ${idx + 1}: ${m.mockScope}`,
      label: `Week ${idx + 1} mock · ${formatShortISTDate(m.date)}`,
      detail: m.mockScope || 'Chapters covered that week',
      dayNumber: m.dayNumber,
    })),
  ]
}

function MockTestArena({
  classLevel,
  data,
  loading,
  scopeOptions,
  generateCost,
  onSelectScope,
}: {
  userId: string
  classLevel: string
  data: any
  loading: boolean
  scopeOptions: MockScopeOption[]
  generateCost: number
  onSelectScope: (scope: string) => void
}) {
  const [secondsLeft, setSecondsLeft] = useState(180 * 60)
  const [timerRunning, setTimerRunning] = useState(false)
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({})
  const [selfScores, setSelfScores] = useState<Record<string, number>>({})
  const [submitted, setSubmitted] = useState(false)


  useEffect(() => {
    if (!timerRunning || submitted) return
    const id = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setTimerRunning(false)
          setSubmitted(true)
          return 0
        }
        return s - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [timerRunning, submitted])

  const hrs = String(Math.floor(secondsLeft / 3600)).padStart(2, '0')
  const mins = String(Math.floor((secondsLeft % 3600) / 60)).padStart(2, '0')
  const secs = String(secondsLeft % 60).padStart(2, '0')

  const sections: any[] = data?.sections || []
  const totalSampledMarks = sections.reduce(
    (sum, sec) => sum + (sec.questions || []).reduce((a: number, q: any) => a + (q.marks || 1), 0),
    0
  )
  const earnedMarks = sections.reduce(
    (sum, sec) =>
      sum +
      (sec.questions || []).reduce((a: number, q: any) => {
        if (q.kind === 'mcq') {
          return a + (mcqAnswers[q.id] === q.correctIndex ? q.marks || 1 : 0)
        }
        return a + (selfScores[q.id] || 0)
      }, 0),
    0
  )

  return (
    <div className="space-y-6">
      {/* Exam Control Header */}
      <DashCard tone="primary" size="md" className="flex flex-wrap items-center justify-between gap-5">
        <div className="space-y-1">
          <h2 className="font-editorial text-2xl text-white">
            {data?.examTitle || `CBSE ${classLevel} 3-Hour Mock Test`}
          </h2>
          <p className="text-sm text-white/80">
            Scope: {data?.scope || 'Full Crash Course Syllabus'} · Standard 180-minute board clock
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-white/25 bg-white/10 px-4 py-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {hrs}:{mins}:{secs}
          </div>
          <button
            type="button"
            onClick={() => setTimerRunning((r) => !r)}
            disabled={submitted}
            className="cursor-pointer rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-accent-primary hover:bg-accent-primary-soft disabled:opacity-60"
          >
            {timerRunning ? 'Pause clock' : 'Start 3-hr timer'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTimerRunning(false)
              setSubmitted((v) => !v)
            }}
            className="cursor-pointer rounded-lg border border-white/35 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"
          >
            {submitted ? 'Continue editing' : 'Submit & evaluate'}
          </button>
        </div>
      </DashCard>

      {/* New paper selector: every click generates a fresh paper and spends tokens */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-ink-secondary">
          New paper · {generateCost} {generateCost === 1 ? 'token' : 'tokens'}:
        </span>
        {scopeOptions.map((o) => {
          const current = data?.scope === o.scope
          return (
            <button
              key={o.scope}
              type="button"
              disabled={loading}
              title={o.detail}
              aria-current={current ? 'true' : undefined}
              onClick={() => onSelectScope(o.scope)}
              className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                current
                  ? 'border-primary bg-accent-primary-soft text-ink-primary'
                  : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
              }`}
            >
              {o.label}
            </button>
          )
        })}
      </div>

      {submitted && (
        <DashCard tone="soft" size="md" className="flex flex-wrap items-center justify-between gap-4 border-accent-sage/50">
          <div>
            <h3 className="font-editorial text-xl text-ink-primary">
              Score: {earnedMarks} / {totalSampledMarks} marks on sampled sections
            </h3>
            <p className="text-sm text-ink-secondary">
              Review the official CBSE step-marking breakdown below each question to award subjective step credits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubmitted(false)
              setMcqAnswers({})
              setSelfScores({})
              setSecondsLeft(180 * 60)
            }}
            className={btnGhost}
          >
            Reset exam
          </button>
        </DashCard>
      )}

      {loading ? (
        <DashCard size="md" className="py-12 text-center text-sm text-ink-muted">
          Preparing 3-hour board examination paper…
        </DashCard>
      ) : (
        <div className="space-y-6">
          {sections.map((sec) => (
            <DashCard key={sec.sectionId} size="md" className="space-y-5">
              <h3 className="border-b border-border-subtle pb-3 font-editorial text-xl text-ink-primary">
                {sec.title}
              </h3>
              <div className="space-y-5">
                {(sec.questions || []).map((q: any, qIdx: number) => (
                  <div key={q.id} className="space-y-3 rounded-xl border border-border-subtle bg-canvas p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold leading-relaxed text-ink-primary">
                        Q{qIdx + 1}. {q.question}
                      </p>
                      <span className="shrink-0 rounded bg-surface px-2 py-0.5 text-xs font-medium tabular-nums text-ink-secondary border border-border-subtle">
                        {q.marks} {q.marks === 1 ? 'mark' : 'marks'}
                      </span>
                    </div>

                    {q.kind === 'mcq' && Array.isArray(q.options) ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {q.options.map((opt: string, oIdx: number) => {
                          const picked = mcqAnswers[q.id] === oIdx
                          const isRight = q.correctIndex === oIdx
                          let tone = 'border-border-subtle bg-surface text-ink-primary hover:bg-canvas-soft'
                          if (submitted) {
                            if (isRight) tone = 'border-accent-sage bg-accent-sage-soft text-ink-primary font-medium'
                            else if (picked) tone = 'border-destructive/50 bg-destructive/5 text-ink-primary'
                          } else if (picked) {
                            tone = 'border-primary bg-primary text-white'
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={submitted}
                              onClick={() => setMcqAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                              className={`cursor-pointer rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors ${tone}`}
                            >
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label htmlFor={`ans-${q.id}`} className="sr-only">
                          Write your steps for Q{qIdx + 1}
                        </label>
                        <textarea
                          id={`ans-${q.id}`}
                          rows={3}
                          placeholder="Write Given, Formula, Substitution, and Boxed Final Answer…"
                          className="w-full rounded-lg border border-border-subtle bg-surface p-3 text-sm text-ink-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        />
                        {submitted && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                            <span className="font-medium text-ink-secondary">Self-grade step marks:</span>
                            {Array.from({ length: (q.marks || 2) + 1 }, (_, m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setSelfScores((prev) => ({ ...prev, [q.id]: m }))}
                                className={`cursor-pointer rounded px-2.5 py-1 font-mono tabular-nums ${
                                  (selfScores[q.id] ?? 0) === m
                                    ? 'bg-accent-sage text-white'
                                    : 'border border-border-subtle bg-surface text-ink-secondary'
                                }`}
                              >
                                {m}/{q.marks}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {submitted && q.markingScheme && (
                      <div className="rounded-lg border border-accent-sage/30 bg-accent-sage-soft/50 p-3 text-xs leading-relaxed text-ink-primary">
                        <span className="font-semibold text-accent-sage">Marking scheme: </span>
                        {q.markingScheme}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </DashCard>
          ))}
        </div>
      )}
    </div>
  )
}

/* ============================================================================
 * 2. FULL CHAPTER FLOW CHARTS STUDIO (with Animated Playback + Teach Action)
 * ============================================================================ */
function ChapterFlowchartStudio({
  userId,
  moduleId,
  artifactId,
  subject,
  data,
  loading,
}: {
  userId: string
  moduleId: string | null
  artifactId?: string | null
  subject?: string
  data: any
  loading: boolean
}) {
  const nodes: Array<{ id: string; label: string; detail?: string; role?: string; row?: number; col?: number }> =
    useMemo(() => data?.nodes || [], [data?.nodes])
  const edges: Array<{ from: string; to: string; label?: string }> = useMemo(() => data?.edges || [], [data?.edges])
  const [animStep, setAnimStep] = useState<number | null>(null)
  const [animTotalSteps, setAnimTotalSteps] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [mermaidSvg, setMermaidSvg] = useState<string>('')
  const [mermaidError, setMermaidError] = useState<string | null>(null)
  const svgContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setAnimStep(null)
    setPlaying(false)
  }, [nodes.length, data?.chapterTitle])

  useEffect(() => {
    if (!mermaidSvg) return
    const total = applyMermaidStepAnimation(svgContainerRef.current, playing ? animStep : null)
    if (total > 0 && total !== animTotalSteps) {
      setAnimTotalSteps(total)
    }
  }, [mermaidSvg, playing, animStep, animTotalSteps])

  useEffect(() => {
    if (!playing) return
    const total = animTotalSteps || nodes.length
    if (total === 0) {
      setPlaying(false)
      setAnimStep(null)
      return
    }
    const current = animStep ?? 1
    if (current >= total) {
      const doneTimer = setTimeout(() => {
        setPlaying(false)
        setAnimStep(null)
      }, 950)
      return () => clearTimeout(doneTimer)
    }
    const timer = setTimeout(() => {
      setAnimStep(current + 1)
    }, 850)
    return () => clearTimeout(timer)
  }, [playing, animStep, animTotalSteps, nodes.length])

  const mermaidSource = useMemo(() => {
    const rawSyntax = String(data?.chalkboardSyntax || '').trim()
    if (rawSyntax && isMermaidSyntax(rawSyntax)) return rawSyntax
    if (nodes.length > 0) return nodesEdgesToMermaid(nodes, edges)
    return rawSyntax || ''
  }, [data?.chalkboardSyntax, nodes, edges])

  useEffect(() => {
    let active = true
    if (!mermaidSource) {
      setMermaidSvg('')
      return
    }
    setMermaidError(null)
    // Per-diagram config: wider text wrapping so long concept names do not become thin, tall
    // columns with split words (AGENTS.md invariant 8). Apply flowchart init only for flowchart/graph diagrams
    // so non-flowchart Mermaid v11 types (mindmap, stateDiagram-v2, sequenceDiagram, timeline, etc.) render cleanly.
    const trimmedMermaid = mermaidSource.trimStart()
    const isFlowchartGraph = /^(?:flowchart|graph)\b/i.test(trimmedMermaid)
    const source =
      trimmedMermaid.startsWith('%%{') || !isFlowchartGraph || !isMermaidSyntax(mermaidSource)
        ? mermaidSource
      : `%%{init: {"flowchart": {"wrappingWidth": 280, "nodeSpacing": 48, "rankSpacing": 52}}}%%
${mermaidSource}`
    renderMermaidToSvg(source)
      .then((res) => {
        if (active) setMermaidSvg(res.svg)
      })
      .catch((err) => {
        if (!active) return
        if (nodes.length > 0) {
          renderMermaidToSvg(nodesEdgesToMermaid(nodes, edges))
            .then((res2) => {
              if (active) {
                setMermaidSvg(res2.svg)
                setMermaidError(null)
              }
            })
            .catch(() => {
              if (active) setMermaidError(err?.message || 'Unable to render Mermaid flowchart')
            })
        } else {
          setMermaidError(err?.message || 'Unable to render Mermaid flowchart')
        }
      })
    return () => {
      active = false
    }
  }, [mermaidSource])

  const fcQuery = new URLSearchParams({ tool: 'chapter-flowcharts' })
  if (artifactId) fcQuery.set('artifactId', artifactId)
  if (data?.chapterTitle) fcQuery.set('topic', data.chapterTitle)
  if (subject) fcQuery.set('subject', subject)
  const teachHref = `/dashboard/${userId}/class/tool-chapter-flowcharts?${fcQuery.toString()}`

  if (loading) {
    return (
      <DashCard size="md" className="py-16 text-center text-sm text-ink-muted">
        Mapping whole-chapter concept architecture…
      </DashCard>
    )
  }

  // Nothing generated yet: the start card above owns this state (no empty map or Teach button).
  if (!data) return null

  return (
    <div className="space-y-5">
      <DashCard size="md" className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h2 className="font-editorial text-2xl text-ink-primary">
            {data?.chapterTitle || 'Chapter Concept Map'}
          </h2>
          {data?.summary && <p className="text-sm text-ink-secondary">{data.summary}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(nodes.length > 1 || Boolean(mermaidSvg)) && (
            <button
              type="button"
              onClick={() => {
                if (playing) {
                  setPlaying(false)
                  setAnimStep(null)
                } else {
                  setAnimStep(1)
                  setPlaying(true)
                }
              }}
              className={btnGhost}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">
                {playing ? 'stop' : 'play_circle'}
              </span>
              <span>
                {playing
                  ? `Stop (${animStep ?? 1}/${animTotalSteps || nodes.length})`
                  : 'Animate flow'}
              </span>
            </button>
          )}

          <Link href={teachHref} className={btnPrimary}>
            <span aria-hidden="true" className="material-symbols-outlined text-lg">co_present</span>
            <span>Explain / Teach this Flowchart</span>
          </Link>
        </div>
      </DashCard>

      {/* Pure-SVG Mermaid.js Flowchart Canvas */}
      <DashCard size="md" className="overflow-x-auto bg-white p-3 sm:p-6">
        {mermaidSvg ? (
          <div
            ref={svgContainerRef}
            role="img"
            aria-label={`Mermaid concept flowchart for ${data?.chapterTitle || 'selected chapter'}`}
            className="mx-auto flex w-full justify-center overflow-x-auto [&>svg]:h-auto [&>svg]:min-w-[260px] [&>svg]:max-w-full"
            dangerouslySetInnerHTML={{ __html: mermaidSvg }}
          />
        ) : mermaidError ? (
          <p className="py-8 text-center text-sm text-ink-secondary">{mermaidError}</p>
        ) : (
          <p className="py-12 text-center text-sm text-ink-muted">Rendering Mermaid diagram…</p>
        )}
      </DashCard>
    </div>
  )
}

/* 3. Removed QuestionGeneratorStudio (consolidated into PracticePaperPipelineStudio) */

/* ============================================================================
 * 4. 5-STAGE PRACTICE PAPER GENERATOR STUDIO
 * ============================================================================ */
const PAPER_STAGES = [
  '1. Give chapter',
  '2. Categorize topics',
  '3. Analyze sample papers',
  '4. Find pattern',
  '5. Design full paper',
]

function PracticePaperPipelineStudio({
  userId,
  artifactId,
  data,
  loading,
  pipelineStage,
}: {
  userId: string
  artifactId?: string | null
  data: any
  loading: boolean
  pipelineStage: number
}) {
  const [showKey, setShowKey] = useState(false)

  // Nothing generated yet: no pipeline that claims "All 5 stages complete".
  if (!data && !loading) return null

  const sum = (xs: number[]) => xs.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
  // Marks shown must match what is actually on the paper, not a target the generator may have missed.
  const paperMarks = sum(
    (data?.sections || []).flatMap((sec: any) => (sec.questions || []).map((q: any) => Number(q.marks) || 0))
  )
  const blueprintRows: any[] = data?.stages?.patternBlueprint || []
  const blueprintMarks = sum(blueprintRows.map((r) => Number(r.totalMarks) || 0))

  return (
    <div className="space-y-6">
      {/* 5-Stage Pipeline Progress Bar */}
      <DashCard size="sm" className="space-y-3">
        <div className="flex items-center justify-between text-xs text-ink-secondary">
          <span className="font-medium text-ink-primary">5-stage paper synthesis pipeline</span>
          <span className="tabular-nums">{loading ? `Running stage ${pipelineStage} of 5…` : 'All 5 stages complete'}</span>
        </div>
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          {PAPER_STAGES.map((label, idx) => {
            const stepNum = idx + 1
            const done = !loading || pipelineStage > stepNum
            const active = loading && pipelineStage === stepNum
            return (
              <li
                key={label}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  done
                    ? 'border-accent-sage/50 bg-accent-sage-soft text-ink-primary'
                    : active
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-canvas text-ink-muted'
                }`}
              >
                {label}
              </li>
            )
          })}
        </ol>
      </DashCard>

      {loading ? (
        <DashCard size="md" className="py-14 text-center text-sm text-ink-muted">
          Analyzing sample papers, building blueprint, and typesetting full chapter paper…
        </DashCard>
      ) : (
        data && (
          <>
            {/* Stages 2–4 Diagnostic Cards + Blueprint Table */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <DashCard size="md" className="space-y-3 lg:col-span-5">
                <h3 className="font-editorial text-lg text-ink-primary">
                  Categorized topics &amp; sample analysis
                </h3>
                <div className="space-y-2 text-xs text-ink-secondary">
                  <p>
                    <strong className="text-ink-primary">Core concepts: </strong>
                    {(data.stages?.categorizedTopics?.coreConcepts || []).join(', ')}
                  </p>
                  <p>
                    <strong className="text-ink-primary">Theorems &amp; laws: </strong>
                    {(data.stages?.categorizedTopics?.theoremsAndLaws || []).join(', ')}
                  </p>
                  <p>
                    <strong className="text-ink-primary">Competency weightage: </strong>
                    {data.stages?.samplePaperAnalysis?.competencySharePercent || 50}% NEP 2020 competency items
                  </p>
                </div>
              </DashCard>

              <DashCard size="md" className="overflow-x-auto lg:col-span-7">
                <table className="w-full text-left text-xs">
                  <caption className="mb-2 text-left font-editorial text-lg text-ink-primary">
                    Paper pattern blueprint ({blueprintMarks || data.totalMarks || 40} marks · {data.durationMinutes || 90} min)
                  </caption>
                  <thead>
                    <tr className="border-b border-border-subtle text-ink-muted">
                      <th scope="col" className="py-2 pr-3 font-medium">Section</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Question format</th>
                      <th scope="col" className="py-2 pr-3 font-medium tabular-nums">Questions</th>
                      <th scope="col" className="py-2 font-medium tabular-nums">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/60">
                    {blueprintRows.map((row: any, i: number) => (
                      <tr key={i}>
                        <td className="py-2 pr-3 font-medium text-ink-primary">{row.section}</td>
                        <td className="py-2 pr-3 text-ink-secondary">{row.itemType}</td>
                        <td className="py-2 pr-3 tabular-nums text-ink-secondary">
                          {row.count} × {row.marksEach}m
                        </td>
                        <td className="py-2 font-semibold tabular-nums text-ink-primary">{row.totalMarks}m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {paperMarks > 0 && blueprintMarks > 0 && paperMarks !== blueprintMarks && (
                  <p className="mt-3 text-xs text-ink-muted">
                    This paper covers {paperMarks} of the {blueprintMarks} blueprint marks.
                  </p>
                )}
              </DashCard>
            </div>

            {/* Stage 5: Full Printable Question Paper (the only thing printed, see globals.css) */}
            <DashCard size="lg" className="space-y-6" data-print-root="">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
                <div>
                  <h2 className="font-editorial text-2xl text-ink-primary">
                    {subjectLabel(data.subject)}: {data.chapterTitle} — Practice Paper
                  </h2>
                  <p className="text-sm text-ink-secondary tabular-nums">
                    Maximum Marks: {paperMarks || data.totalMarks || 40} · Time Allowed: {data.durationMinutes || 90} Minutes
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {artifactId && (
                    <Link
                      href={getArtifactOpenHref(userId, 'practice-paper', artifactId)}
                      className={btnPrimary}
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-lg">edit_document</span>
                      <span>Solve online</span>
                    </Link>
                  )}
                  <button type="button" onClick={() => setShowKey((v) => !v)} className={btnGhost}>
                    <span>{showKey ? 'Hide marking key' : 'Show marking key'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => typeof window !== 'undefined' && window.print()}
                    className={artifactId ? btnGhost : btnPrimary}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-lg">print</span>
                    <span>Print / Save PDF</span>
                  </button>
                </div>
              </div>

              <div className="space-y-6">
                {(data.sections || []).map((sec: any, sIdx: number) => (
                  <div key={sec.id || sIdx} className="space-y-3">
                    <h3 className="text-base font-semibold text-primary">{sec.title || sec.name || `Section ${sIdx + 1}`}</h3>
                    <ol className="space-y-3">
                      {(sec.questions || []).map((q: any, qIdx: number) => {
                        const qNumber = q.q_no || q.qNo || qIdx + 1
                        const qBody = q.question || q.question_text || q.prompt || ''
                        const qOpts: string[] = Array.isArray(q.options) ? q.options : []
                        const qAnswer = q.answer || q.correct_answer || ''
                        const qExplanation = q.solution || q.explanation || ''
                        const qMarkingStr = Array.isArray(q.marking_scheme)
                          ? q.marking_scheme.map((m: any) => `${m.step} (${m.marks}m)`).join(' · ')
                          : q.markingScheme || ''
                        return (
                          <li
                            key={q.id || qIdx}
                            className="space-y-2 rounded-xl border border-border-subtle bg-canvas p-4 text-sm"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-2 flex-1">
                                <p className="font-medium leading-relaxed text-ink-primary">
                                  Q{qNumber}. {qBody}
                                </p>
                                {qOpts.length > 0 && (
                                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs text-ink-secondary pt-1">
                                    {qOpts.map((opt, oIdx) => (
                                      <li key={oIdx} className="rounded-lg border border-border-subtle bg-surface px-3 py-1.5">
                                        {String.fromCharCode(65 + oIdx)}. {opt}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <div className="flex flex-col items-end gap-1 shrink-0">
                                <span className="font-mono text-xs font-semibold tabular-nums text-ink-secondary">
                                  [{q.marks}m]
                                </span>
                                {q.difficulty && (
                                  <span className="text-[10px] text-ink-muted">{q.difficulty}</span>
                                )}
                              </div>
                            </div>
                            {showKey && (qAnswer || qExplanation || qMarkingStr) && (
                              <div className="space-y-1 rounded-lg bg-accent-sage-soft p-2.5 text-xs text-ink-primary">
                                {qAnswer && (
                                  <p>
                                    <strong className="text-accent-sage">Answer: </strong>
                                    {qAnswer}
                                  </p>
                                )}
                                {qExplanation && (
                                  <p className="text-ink-secondary">
                                    <strong className="text-ink-primary">Explanation: </strong>
                                    {qExplanation}
                                  </p>
                                )}
                                {qMarkingStr && (
                                  <p className="text-ink-muted">
                                    <strong>Marking scheme: </strong>
                                    {qMarkingStr}
                                  </p>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            </DashCard>
          </>
        )
      )}
    </div>
  )
}

/* ============================================================================
 * 5. 3D INTERACTIVE MODELS STUDIO
 * ============================================================================ */
const SOLID_PRESETS: Array<{
  label: string
  sceneType: VisualizationSceneType
  params: Record<string, any>
  formulaSummary: string
}> = [
  {
    label: 'Cylinder (Mensuration)',
    sceneType: 'geometry_3d',
    params: { shape: 'cylinder', dimension1: 3, dimension2: 4, wireframe: false },
    formulaSummary: 'CSA = 2πrh · TSA = 2πr(r + h) · Volume = πr²h',
  },
  {
    label: 'Right Circular Cone',
    sceneType: 'geometry_3d',
    params: { shape: 'cone', dimension1: 3, dimension2: 4, wireframe: false },
    formulaSummary: 'Slant height l = √(r² + h²) · CSA = πrl · Volume = ⅓πr²h',
  },
  {
    label: 'Sphere',
    sceneType: 'geometry_3d',
    params: { shape: 'sphere', dimension1: 3.5, dimension2: 3.5, wireframe: false },
    formulaSummary: 'Surface Area = 4πr² · Volume = (4/3)πr³',
  },
  {
    label: 'Cube & Cuboid',
    sceneType: 'geometry_3d',
    params: { shape: 'cuboid', dimension1: 4, dimension2: 3, wireframe: false },
    formulaSummary: 'TSA = 2(lb + bh + hl) · Volume = l × b × h',
  },
  {
    label: 'Conic Cross-Section Slice',
    sceneType: 'geometry_cross_section',
    params: { shape: 'cone', slicePosition: 0.2, sliceAngle: 25 },
    formulaSummary: 'Horizontal plane → Circle · Tilted plane → Ellipse / Parabola',
  },
  {
    label: 'Cylinder Cutting Plane',
    sceneType: 'geometry_cross_section',
    params: { shape: 'cylinder', slicePosition: 0, sliceAngle: 35 },
    formulaSummary: 'Parallel to base → Circle · Angled slice → Ellipse',
  },
]

/** Surface area / volume for the solid exactly as Geometry3DScene draws it (radius = dimension1 / 2). */
function solidMeasurements(params: Record<string, any>): {
  given: string
  rows: Array<{ label: string; formula: string; value: string }>
} | null {
  const shape = String(params.shape || '').toLowerCase()
  const d1 = Number(params.dimension1) || 3
  const d2 = Number(params.dimension2) || 3
  const d3 = Number(params.dimension3) || 3
  const n = (x: number) => (Math.round(x * 100) / 100).toLocaleString('en-IN')
  const sq = (x: number) => `${n(x)} cm²`
  const cu = (x: number) => `${n(x)} cm³`
  const PI = Math.PI
  const r = d1 / 2
  switch (shape) {
    case 'cylinder':
      return {
        given: `r = ${n(r)} cm, h = ${n(d2)} cm`,
        rows: [
          { label: 'CSA', formula: '2πrh', value: sq(2 * PI * r * d2) },
          { label: 'TSA', formula: '2πr(r + h)', value: sq(2 * PI * r * (r + d2)) },
          { label: 'Volume', formula: 'πr²h', value: cu(PI * r * r * d2) },
        ],
      }
    case 'cone': {
      const l = Math.sqrt(r * r + d2 * d2)
      return {
        given: `r = ${n(r)} cm, h = ${n(d2)} cm`,
        rows: [
          { label: 'Slant height l', formula: '√(r² + h²)', value: `${n(l)} cm` },
          { label: 'CSA', formula: 'πrl', value: sq(PI * r * l) },
          { label: 'TSA', formula: 'πr(l + r)', value: sq(PI * r * (l + r)) },
          { label: 'Volume', formula: '⅓πr²h', value: cu((PI * r * r * d2) / 3) },
        ],
      }
    }
    case 'sphere':
      return {
        given: `r = ${n(r)} cm`,
        rows: [
          { label: 'Surface area', formula: '4πr²', value: sq(4 * PI * r * r) },
          { label: 'Volume', formula: '(4/3)πr³', value: cu((4 / 3) * PI * r ** 3) },
        ],
      }
    case 'cuboid':
    case 'box':
      return {
        given: `l = ${n(d1)} cm, b = ${n(d2)} cm, h = ${n(d3)} cm`,
        rows: [
          { label: 'TSA', formula: '2(lb + bh + hl)', value: sq(2 * (d1 * d2 + d2 * d3 + d3 * d1)) },
          { label: 'Volume', formula: 'l × b × h', value: cu(d1 * d2 * d3) },
        ],
      }
    case 'cube':
      return {
        given: `a = ${n(d1)} cm`,
        rows: [
          { label: 'TSA', formula: '6a²', value: sq(6 * d1 * d1) },
          { label: 'Volume', formula: 'a³', value: cu(d1 ** 3) },
        ],
      }
    default:
      return null
  }
}

function Interactive3DModelsStudio({
  userId: _userId,
  generatedId,
  initialPresetLabel,
  onSelectPreset,
}: {
  userId: string
  generatedId?: string | null
  initialPresetLabel?: string | null
  onSelectPreset?: (preset: (typeof SOLID_PRESETS)[number]) => void
}) {
  const [presetIdx, setPresetIdx] = useState(() => {
    if (!initialPresetLabel) return 0
    const idx = SOLID_PRESETS.findIndex(
      (p) => p.label.toLowerCase() === initialPresetLabel.toLowerCase()
    )
    return idx >= 0 ? idx : 0
  })
  const active = SOLID_PRESETS[presetIdx]
  const [liveParams, setLiveParams] = useState<Record<string, any>>(active.params)
  useEffect(() => setLiveParams(active.params), [active])
  const measurements = active.sceneType === 'geometry_3d' ? solidMeasurements(liveParams) : null

  useEffect(() => {
    if (!initialPresetLabel) return
    const idx = SOLID_PRESETS.findIndex(
      (p) => p.label.toLowerCase() === initialPresetLabel.toLowerCase()
    )
    if (idx >= 0) setPresetIdx(idx)
  }, [initialPresetLabel])

  useEffect(() => {
    if (!generatedId) {
      onSelectPreset?.(SOLID_PRESETS[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generatedId])

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-4">
        <h2 className="font-editorial text-xl text-ink-primary">Select 3D geometric model</h2>
        <div className="space-y-2">
          {SOLID_PRESETS.map((preset, idx) => {
            const selected = idx === presetIdx
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setPresetIdx(idx)
                  onSelectPreset?.(preset)
                }}
                className={`w-full cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                  selected
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-surface text-ink-primary hover:bg-canvas-soft'
                }`}
              >
                <p className="text-sm font-semibold">{preset.label}</p>
                <p className={`mt-1 text-xs ${selected ? 'text-white/80' : 'text-ink-secondary'}`}>
                  {preset.formulaSummary}
                </p>
              </button>
            )
          })}
        </div>

        {measurements && (
          <DashCard size="sm" className="space-y-2" aria-live="polite">
            <h3 className="text-sm font-semibold text-ink-primary">Live measurements</h3>
            <p className="text-xs text-ink-muted">{measurements.given}</p>
            <dl className="space-y-1.5 text-sm">
              {measurements.rows.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-secondary">
                    {row.label} <span className="text-xs text-ink-muted">= {row.formula}</span>
                  </dt>
                  <dd className="shrink-0 font-semibold tabular-nums text-ink-primary">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-ink-muted">Move the sliders to see the values change. π ≈ 3.14</p>
          </DashCard>
        )}
      </div>

      <div className="h-[360px] sm:h-[460px] lg:col-span-8 lg:h-[560px]">
        <VisualizationViewport
          sceneType={active.sceneType}
          initialParams={active.params}
          title={active.label}
          onParamsChange={setLiveParams}
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 6. FLASH CARDS STUDIO (Spring 3D Flip + Active Recall Confidence)
 * ============================================================================ */
type FlashRating = 'again' | 'hard' | 'good' | 'easy'
const FLASH_RATINGS: Array<{ id: FlashRating; label: string; key: string; className: string }> = [
  { id: 'again', label: 'Again', key: '1', className: 'border border-border-subtle bg-surface text-ink-primary hover:bg-canvas-soft' },
  { id: 'hard', label: 'Hard', key: '2', className: 'border border-accent-warm/40 bg-accent-warm-soft/60 text-ink-primary hover:bg-accent-warm-soft' },
  { id: 'good', label: 'Good', key: '3', className: 'bg-secondary text-white hover:opacity-95' },
  { id: 'easy', label: 'Easy', key: '4', className: 'bg-accent-sage text-white hover:opacity-95' },
]

function FlashcardsDeckStudio({
  data,
  loading,
  prefersReducedMotion,
}: {
  data: any
  loading: boolean
  prefersReducedMotion: boolean
}) {
  const cards: Array<{ front: string; back: string; tag?: string }> = data?.cards || []
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [ratings, setRatings] = useState<Record<number, FlashRating>>({})
  const rateKeyRef = useRef<((key: string) => void) | null>(null)

  useEffect(() => {
    setIndex(0)
    setFlipped(false)
    setRatings({})
  }, [data?.chapterTitle, cards.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return
      }
      if (e.key === ' ') {
        e.preventDefault()
        setFlipped((f) => !f)
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        rateKeyRef.current?.(e.key)
      } else if (e.key === 'ArrowRight' && cards.length > 0) {
        setFlipped(false)
        setIndex((i) => (i + 1) % cards.length)
      } else if (e.key === 'ArrowLeft' && cards.length > 0) {
        setFlipped(false)
        setIndex((i) => (i - 1 + cards.length) % cards.length)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cards.length])

  if (loading) {
    return (
      <DashCard size="md" className="py-16 text-center text-sm text-ink-muted">
        Building active-recall flashcard deck from chapter concepts &amp; notes…
      </DashCard>
    )
  }

  const current = cards[index]
  if (!current) return null

  const ratingValues = Object.values(ratings)
  const knownCount = ratingValues.filter((r) => r === 'good' || r === 'easy').length
  const reviewIdx = cards.map((_, i) => i).filter((i) => ratings[i] === 'again' || ratings[i] === 'hard')
  const deckDone = ratingValues.length >= cards.length

  const rateAndAdvance = (rating: FlashRating) => {
    const nextRatings = { ...ratings, [index]: rating }
    setRatings(nextRatings)
    setFlipped(false)
    // Move to the next card that has not been rated yet; stay put once the deck is done.
    for (let step = 1; step <= cards.length; step++) {
      const i = (index + step) % cards.length
      if (!nextRatings[i]) {
        setIndex(i)
        return
      }
    }
  }

  // Number keys 1–4 rate the card, only once its answer is showing.
  rateKeyRef.current = (key: string) => {
    if (!flipped) return
    const r = FLASH_RATINGS.find((x) => x.key === key)
    if (r) rateAndAdvance(r.id)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between text-xs text-ink-secondary">
        <span className="font-medium tabular-nums">
          Card {index + 1} of {cards.length}
        </span>
        <span className="font-medium tabular-nums text-accent-sage">
          Known {knownCount} / {cards.length}
          {reviewIdx.length > 0 && <span className="text-ink-secondary"> · {reviewIdx.length} to review</span>}
        </span>
      </div>

      {deckDone && (
        <DashCard tone="soft" size="sm" role="status" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-primary">
            <span className="font-semibold">Deck done.</span> You knew {knownCount} of {cards.length}
            {reviewIdx.length > 0 ? `; ${reviewIdx.length} need another look.` : '. Great recall!'}
          </p>
          <div className="flex gap-2">
            {reviewIdx.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  // Clear only the missed cards and jump to the first one.
                  setRatings((prev) => {
                    const next = { ...prev }
                    for (const i of reviewIdx) delete next[i]
                    return next
                  })
                  setFlipped(false)
                  setIndex(reviewIdx[0])
                }}
                className={btnPrimary}
              >
                Review missed cards
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRatings({})
                setFlipped(false)
                setIndex(0)
              }}
              className={btnGhost}
            >
              Restart deck
            </button>
          </div>
        </DashCard>
      )}

      {/* Interactive 3D Flip Card */}
      <div style={{ perspective: 1200 }}>
        <motion.button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          animate={{ rotateY: prefersReducedMotion ? 0 : flipped ? 180 : 0 }}
          transition={{ type: 'spring', bounce: 0, duration: 0.38 }}
          style={{ transformStyle: 'preserve-3d' }}
          className="relative min-h-[240px] w-full cursor-pointer rounded-2xl border border-border-subtle bg-surface p-5 text-left shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm sm:min-h-[290px] sm:p-8"
          aria-label={flipped ? 'Answer side. Click or press Space to flip to question.' : 'Question side. Click or press Space to reveal answer.'}
        >
          {/* Front */}
          <div
            style={{ backfaceVisibility: prefersReducedMotion ? 'visible' : 'hidden' }}
            className={`${prefersReducedMotion && flipped ? 'hidden' : 'flex'} h-full min-h-[220px] flex-col justify-between`}
          >
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span className="rounded bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
                {current.tag || 'Prompt'}
              </span>
              <span>Click or press Space to flip</span>
            </div>
            <p className="my-6 font-editorial text-2xl leading-snug text-ink-primary">
              {current.front}
            </p>
            <span className="text-xs font-medium text-secondary">Reveal answer</span>
          </div>

          {/* Back */}
          <div
            style={{
              backfaceVisibility: prefersReducedMotion ? 'visible' : 'hidden',
              transform: prefersReducedMotion ? 'none' : 'rotateY(180deg)',
            }}
            className={`${
              prefersReducedMotion ? (flipped ? 'flex' : 'hidden') : 'absolute inset-0 flex p-8'
            } flex-col justify-between rounded-2xl bg-accent-sage-soft/60`}
          >
            <div className="flex items-center justify-between text-xs text-accent-sage">
              <span className="font-semibold">Answer &amp; explanation</span>
              <span>Click to flip back</span>
            </div>
            <p className="my-6 text-lg font-medium leading-relaxed text-ink-primary">
              {current.back}
            </p>
            <span className="text-xs text-ink-secondary">Rate your recall below · keys 1–4</span>
          </div>
        </motion.button>
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <button
            type="button"
            onClick={() => {
              setFlipped(false)
              setIndex((i) => (i - 1 + cards.length) % cards.length)
            }}
            className={`${btnGhost} w-full sm:w-auto`}
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => {
              setFlipped(false)
              setIndex((i) => (i + 1) % cards.length)
            }}
            className={`${btnGhost} w-full sm:w-auto`}
          >
            Next
          </button>
        </div>

        {flipped ? (
          <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:grid-cols-4" role="group" aria-label="How well did you recall this card?">
            {FLASH_RATINGS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => rateAndAdvance(r.id)}
                aria-keyshortcuts={r.key}
                className={`min-h-11 cursor-pointer rounded-lg px-3 text-sm font-medium transition-[opacity,background-color] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm sm:px-3.5 ${r.className}`}
              >
                {r.label}
                <span className="ml-1.5 hidden text-[11px] opacity-70 sm:inline">{r.key}</span>
              </button>
            ))}
          </div>
        ) : (
          <button type="button" onClick={() => setFlipped(true)} className={`${btnPrimary} min-h-11 w-full sm:w-auto`}>
            Show answer
            <span className="ml-1.5 hidden text-[11px] opacity-70 sm:inline">Space</span>
          </button>
        )}
      </div>
    </div>
  )
}

/* ============================================================================
 * 7. QUICK LAST MINUTE QUESTION PRACTICE CARDS
 * ============================================================================ */
function QuickPracticeSprintStudio({
  data,
  loading,
  artifactId,
}: {
  data: any
  loading: boolean
  artifactId?: string | null
}) {
  const cards: Array<{
    id: string
    question: string
    options?: string[]
    answer: string
    marks?: number
    timeLimitSec: number
    markingKey: string[]
  }> = useMemo(() => data?.cards || [], [data?.cards])
  const [started, setStarted] = useState(false)
  const [idx, setIdx] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [timeLeft, setTimeLeft] = useState(45)
  const [streak, setStreak] = useState(0)
  const [timedOut, setTimedOut] = useState(false)
  const [results, setResults] = useState<Record<number, boolean>>({})
  const [selectedOptions, setSelectedOptions] = useState<Record<number, string>>({})
  const [showCorrections, setShowCorrections] = useState(false)

  const current = cards[idx]

  const startCard = (i: number) => {
    setIdx(i)
    setRevealed(false)
    setTimedOut(false)
    setTimeLeft(cards[i]?.timeLimitSec || 45)
  }

  useEffect(() => {
    setStarted(false)
    setResults({})
    setSelectedOptions({})
    setShowCorrections(false)
    setStreak(0)
    setIdx(0)
    setRevealed(false)
    setTimedOut(false)
    setTimeLeft(cards[0]?.timeLimitSec || 45)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.chapterTitle, artifactId, cards.length])

  useEffect(() => {
    if (!started || !current || revealed) return
    const id = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setRevealed(true)
          setTimedOut(true)
          return 0
        }
        return t - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [started, current, revealed])

  const recordedCompletionRef = useRef<string | null>(null)
  useEffect(() => {
    const done = started && cards.length > 0 && Object.keys(results).length >= cards.length
    if (!done || !artifactId) return
    const key = `${artifactId}:${cards.length}`
    if (recordedCompletionRef.current === key) return
    recordedCompletionRef.current = key
    const gotIt = Object.values(results).filter(Boolean).length
    void fetch('/api/focus/practice-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId: artifactId,
        title: data?.chapterTitle || 'Quick Practice Cards',
        gotItCount: gotIt,
        totalCount: cards.length,
      }),
    })
      .then(() => {
        invalidateClientCache('practice:artifacts:')
        invalidateClientCache('leaderboard:')
        invalidateClientCache('notif:')
      })
      .catch(() => {})
  }, [started, cards.length, results, artifactId, data?.chapterTitle])

  if (loading) {
    return (
      <DashCard size="md" className="py-12 text-center text-sm text-ink-muted">
        <span aria-hidden="true" className="material-symbols-outlined mr-2 inline-block align-middle animate-spin text-primary">
          progress_activity
        </span>
        Preparing 45-second exam-eve practice cards…
      </DashCard>
    )
  }

  if (!current) return null

  const solvedCount = Object.values(results).filter(Boolean).length
  const missedIdx = cards.map((_, i) => i).filter((i) => results[i] === false)
  const sprintDone = started && Object.keys(results).length >= cards.length
  const clock = `${String(Math.floor(timeLeft / 60)).padStart(2, '0')}:${String(timeLeft % 60).padStart(2, '0')}`
  const mcqCount = cards.filter((c) => Array.isArray(c.options) && c.options.length > 0).length

  if (!started) {
    return (
      <div className="mx-auto max-w-2xl">
        <DashCard size="lg" className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-editorial text-2xl text-ink-primary">
              {data?.chapterTitle || 'Quick practice deck'}
            </h3>
            <p className="text-sm text-ink-secondary">
              {cards.length} timed practice cards
              {mcqCount > 0 ? ` (${mcqCount} MCQ + ${cards.length - mcqCount} rapid problems)` : ''} · click Start practice when you are ready.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setStarted(true)
              startCard(0)
            }}
            className={btnPrimary}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-lg">play_arrow</span>
            <span>Start practice</span>
          </button>
        </DashCard>
      </div>
    )
  }

  const goNext = (gotIt: boolean) => {
    setStreak((s) => (gotIt ? s + 1 : 0))
    const nextResults = { ...results, [idx]: gotIt }
    setResults(nextResults)
    for (let step = 1; step <= cards.length; step++) {
      const i = (idx + step) % cards.length
      if (nextResults[i] === undefined) return startCard(i)
    }
  }

  const normalizeMatch = (s: string) => s.toLowerCase().replace(/^[a-d][\)\.\:\s]+/i, '').replace(/\s+/g, ' ').trim()

  const handleSelectOption = (opt: string) => {
    if (revealed) return
    setSelectedOptions((prev) => ({ ...prev, [idx]: opt }))
    setRevealed(true)
  }

  const selectedOpt = selectedOptions[idx]
  const currentHasOptions = Array.isArray(current.options) && current.options.length > 0
  const selectedMatchesAnswer =
    currentHasOptions && selectedOpt
      ? normalizeMatch(selectedOpt) === normalizeMatch(current.answer) ||
        normalizeMatch(current.answer).includes(normalizeMatch(selectedOpt))
      : null

  if (sprintDone) {
    const scorePct = Math.round((solvedCount / Math.max(1, cards.length)) * 100)
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <DashCard size="lg" className="space-y-4 text-center" role="status">
          <p className="text-xs font-medium text-ink-secondary">Practice complete</p>
          <p className="font-editorial text-3xl tabular-nums text-ink-primary">
            {solvedCount} / {cards.length} correct ({scorePct}%)
          </p>
          <p className="text-sm text-ink-secondary">
            {missedIdx.length === 0
              ? 'Every card inside the clock. You are exam-ready on this chapter.'
              : `${missedIdx.length} ${missedIdx.length === 1 ? 'card needs' : 'cards need'} another look.`}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCorrections((v) => !v)}
              className={btnPrimary}
            >
              <span>{showCorrections ? 'Hide answers & corrections' : 'Check answers & corrections'}</span>
            </button>
            {missedIdx.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setResults((prev) => {
                    const next = { ...prev }
                    for (const i of missedIdx) delete next[i]
                    return next
                  })
                  setShowCorrections(false)
                  setStreak(0)
                  startCard(missedIdx[0])
                }}
                className={btnGhost}
              >
                Retry missed cards
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setResults({})
                setSelectedOptions({})
                setShowCorrections(false)
                setStreak(0)
                startCard(0)
              }}
              className={btnGhost}
            >
              Restart sprint
            </button>
          </div>
        </DashCard>

        {showCorrections && (
          <div className="space-y-3">
            {cards.map((c, cIdx) => {
              const wasRight = Boolean(results[cIdx])
              const chosen = selectedOptions[cIdx]
              return (
                <DashCard key={c.id || cIdx} size="sm" className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-ink-primary">
                      Q{cIdx + 1}. {c.question}
                    </p>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold ${
                        wasRight ? 'bg-accent-sage-soft text-accent-sage' : 'bg-destructive/10 text-destructive'
                      }`}
                    >
                      {wasRight ? 'Correct' : 'Review'}
                    </span>
                  </div>
                  {chosen && (
                    <p className="text-xs text-ink-secondary">
                      <span className="font-semibold">Your answer: </span>
                      {chosen}
                    </p>
                  )}
                  <p className="text-xs text-accent-sage">
                    <span className="font-semibold">Correct answer: </span>
                    {c.answer}
                  </p>
                  {Array.isArray(c.markingKey) && c.markingKey.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-ink-muted">
                      {c.markingKey.map((step, sIdx) => (
                        <li key={sIdx}>{step}</li>
                      ))}
                    </ul>
                  )}
                </DashCard>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <DashCard size="lg" className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium tabular-nums text-ink-secondary">
            Card {idx + 1} of {cards.length} · Solved {solvedCount} · Streak {streak}
          </span>
          <span
            className={`rounded-lg px-3 py-1 font-mono text-sm font-semibold tabular-nums ${
              timeLeft <= 10 ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'
            }`}
          >
            {clock}
          </span>
        </div>

        <p className="font-editorial text-2xl leading-snug text-ink-primary">{current.question}</p>

        {currentHasOptions && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Answer options">
            {current.options!.map((opt, oIdx) => {
              const isSelected = selectedOpt === opt
              const isCorrectOpt =
                normalizeMatch(opt) === normalizeMatch(current.answer) ||
                normalizeMatch(current.answer).includes(normalizeMatch(opt))
              let optClass =
                'border-border-subtle bg-canvas text-ink-primary hover:border-border-strong hover:bg-surface'
              if (revealed) {
                if (isCorrectOpt) {
                  optClass = 'border-accent-sage bg-accent-sage-soft text-accent-sage font-medium'
                } else if (isSelected) {
                  optClass = 'border-destructive bg-destructive/10 text-destructive'
                }
              }
              return (
                <button
                  key={oIdx}
                  type="button"
                  disabled={revealed}
                  onClick={() => handleSelectOption(opt)}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer disabled:cursor-default ${optClass}`}
                >
                  <span className="font-mono text-xs font-semibold opacity-70">{String.fromCharCode(65 + oIdx)}.</span>
                  <span>{opt}</span>
                </button>
              )
            })}
          </div>
        )}

        {!revealed ? (
          <button type="button" onClick={() => setRevealed(true)} className={btnPrimary}>
            <span>Check answer &amp; marking key</span>
          </button>
        ) : (
          <div className="space-y-4 rounded-xl border border-accent-sage/40 bg-accent-sage-soft/50 p-5">
            {timedOut && (
              <p role="status" className="text-xs font-semibold text-destructive">
                Time&apos;s up. Here is the answer.
              </p>
            )}
            {selectedOpt && (
              <p className={`text-xs font-semibold ${selectedMatchesAnswer ? 'text-accent-sage' : 'text-destructive'}`}>
                {selectedMatchesAnswer ? 'Correct choice!' : `Your choice: ${selectedOpt}`}
              </p>
            )}
            <div>
              <span className="text-xs font-semibold text-accent-sage">Answer</span>
              <p className="mt-0.5 text-lg font-semibold text-ink-primary">{current.answer}</p>
            </div>
            {Array.isArray(current.markingKey) && current.markingKey.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-xs text-ink-secondary">
                {current.markingKey.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              {selectedOpt ? (
                <button
                  type="button"
                  onClick={() => goNext(Boolean(selectedMatchesAnswer && !timedOut))}
                  className={btnPrimary}
                >
                  Next card
                </button>
              ) : (
                <>
                  {!timedOut && (
                    <button type="button" onClick={() => goNext(true)} className={btnPrimary}>
                      Solved in time — Next card
                    </button>
                  )}
                  <button type="button" onClick={() => goNext(false)} className={timedOut ? btnPrimary : btnGhost}>
                    {timedOut ? 'Next card' : 'Missed — Next card'}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </DashCard>
    </div>
  )
}

/* ============================================================================
 * 8. SKETCH PAD STUDIO (1:1 Pointer Capture Rough-Work & Geometry Canvas)
 * ============================================================================ */
function SketchPadStudio({
  userId,
  generatedId,
  initialSubject = 'Maths',
  onSubjectChange,
  onPaperChange,
  onSavedArtifact,
  onRegisterLaunch,
  onBuildLiveHref,
  onInsufficientTokens,
}: {
  userId: string
  generatedId?: string | null
  initialSubject?: string
  onSubjectChange?: (subject: string) => void
  onPaperChange?: (paper: PaperTheme) => void
  onSavedArtifact?: (id: string) => void
  onRegisterLaunch?: (fn: () => Promise<void>) => void
  onBuildLiveHref?: (extra: { artifactId: string; topic?: string | null; preset?: string | null }) => string
  onInsufficientTokens?: (info: { requiredTokens: number; tokenBalance: number; message: string }) => void
}) {
  const router = useRouter()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [tool, setTool] = useState<SketchTool>('pen')
  const [paper, setPaper] = useState<PaperTheme>('grid')
  const [color, setColor] = useState('#1F3852')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [strokes, setStrokes] = useState<StrokeItem[]>([])
  const [redoStack, setRedoStack] = useState<StrokeItem[]>([])
  const [problemText, setProblemText] = useState('')
  const [sketchSubject, setSketchSubject] = useState(initialSubject || 'Maths')
  const [analysis, setAnalysis] = useState<SketchPadAnalysis | null>(null)
  const [analyzedStrokeCount, setAnalyzedStrokeCount] = useState<number>(0)
  const [launchingLive, setLaunchingLive] = useState(false)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const activeStrokeRef = useRef<StrokeItem | null>(null)
  const draftIdRef = useRef<string>(generatedId || createToolArtifactId('sket'))
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  useEffect(() => {
    const targetId = generatedId || draftIdRef.current
    if (!targetId) return
    const existing = getPersistedToolArtifact<SketchPadArtifactPayload>(
      userId,
      'sketch-pad',
      targetId
    )
    if (existing?.payload) {
      setStrokes(existing.payload.strokes || [])
      if (existing.payload.paper) setPaper(existing.payload.paper)
      if (typeof existing.payload.problemText === 'string') setProblemText(existing.payload.problemText)
      if (existing.payload.analysis) setAnalysis(existing.payload.analysis)
      if (typeof existing.payload.analyzedStrokeCount === 'number') {
        setAnalyzedStrokeCount(existing.payload.analyzedStrokeCount)
      }
      if (existing.subject) setSketchSubject(existing.subject)
    }
  }, [userId, generatedId])

  const redraw = useCallback(
    (items: StrokeItem[], inFlight?: StrokeItem | null) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      drawSketchStrokesOnCanvas(ctx, canvas.width, canvas.height, items, paper, inFlight)
    },
    [paper]
  )

  useEffect(() => {
    redraw(strokes, null)
  }, [strokes, redraw])

  const persistSnapshot = useCallback(
    (
      nextStrokes: StrokeItem[],
      nextPaper: PaperTheme = paper,
      nextProblemText: string = problemText,
      nextAnalysis: SketchPadAnalysis | null = analysis,
      nextAnalyzedCount: number = analyzedStrokeCount,
      explicitTitle?: string
    ) => {
      const id = generatedId || draftIdRef.current
      const imageDataUrl =
        nextStrokes.length > 0
          ? renderSketchToDataUrl(nextStrokes, nextPaper, canvasRef.current)
          : null

      const titleText =
        explicitTitle ||
        nextAnalysis?.detectedTopic ||
        (nextProblemText.trim() ? nextProblemText.trim().slice(0, 46) : `Sketch board (${nextPaper})`)

      savePersistedToolArtifact<SketchPadArtifactPayload>(userId, {
        id,
        toolSlug: 'sketch-pad',
        title: titleText,
        chapterTitle: nextAnalysis?.detectedTopic || nextProblemText.trim() || 'Visual Sketch & Geometry Canvas',
        subject: sketchSubject,
        createdAt: new Date().toISOString(),
        payload: {
          strokes: nextStrokes,
          paper: nextPaper,
          problemText: nextProblemText,
          imageDataUrl,
          analysis: nextAnalysis,
          analyzedStrokeCount: nextAnalyzedCount,
        },
      })
      invalidateClientCache('tools:')
      onSavedArtifact?.(id)
      return { id, imageDataUrl }
    },
    [
      paper,
      problemText,
      analysis,
      analyzedStrokeCount,
      generatedId,
      userId,
      sketchSubject,
      onSavedArtifact,
    ]
  )

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getCoords(e)
    const effectiveColor = paper === 'chalkboard' && color === '#1F3852' ? '#FFFFFF' : color
    activeStrokeRef.current = {
      tool,
      color: effectiveColor,
      width: strokeWidth,
      points: [pt],
    }
    redraw(strokes, activeStrokeRef.current)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return
    const pt = getCoords(e)
    activeStrokeRef.current.points.push(pt)
    redraw(strokes, activeStrokeRef.current)
  }

  const onPointerUp = () => {
    if (!activeStrokeRef.current) return
    const finished = activeStrokeRef.current
    activeStrokeRef.current = null
    const nextStrokes = [...strokes, finished]
    setStrokes(nextStrokes)
    setRedoStack([])
    persistSnapshot(nextStrokes)
  }

  const handleSaveBoard = () => {
    persistSnapshot(
      strokes,
      paper,
      problemText,
      analysis,
      analyzedStrokeCount,
      `Sketch board (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
    )
    setSavedNotice('Saved to your sketch boards')
    setTimeout(() => setSavedNotice(null), 2500)
  }

  const handleTeachInLiveClass = useCallback(async () => {
    setLaunchError(null)
    if (strokes.length === 0 && !problemText.trim()) {
      setLaunchError('Draw a diagram or write/type a question on the Sketch Pad first.')
      return
    }
    setLaunchingLive(true)
    try {
      const { id, imageDataUrl } = persistSnapshot(strokes, paper, problemText)
      let resolvedAnalysis = analysis
      let resolvedAnalyzedCount = analyzedStrokeCount

      if (
        imageDataUrl &&
        strokes.length > 0 &&
        (!resolvedAnalysis || resolvedAnalyzedCount !== strokes.length)
      ) {
        const res = await fetch('/api/tools/sketch-analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl,
            problemText,
            subject: sketchSubject,
            paper,
            artifactId: id,
            strokeCount: strokes.length,
          }),
        })
        const json = await res.json().catch(() => ({}))
        if (typeof json?.tokenBalance === 'number') {
          dispatchTokenBalanceSync(json.tokenBalance)
        }
        if (res.status === 402 || json?.code === 'INSUFFICIENT_TOKENS') {
          onInsufficientTokens?.({
            requiredTokens: Number(json.requiredTokens || 1),
            tokenBalance: Number(json.tokenBalance ?? 0),
            message: json.error || 'Need at least 1 token to analyze and teach your sketch live.',
          })
          setLaunchError(json.error || 'Need at least 1 token to analyze your sketch.')
          setLaunchingLive(false)
          return
        }
        if (res.ok && json?.ok && json?.analysis) {
          resolvedAnalysis = json.analysis
          resolvedAnalyzedCount = strokes.length
          setAnalysis(resolvedAnalysis)
          setAnalyzedStrokeCount(resolvedAnalyzedCount)
          persistSnapshot(strokes, paper, problemText, resolvedAnalysis, resolvedAnalyzedCount)
        }
      }

      const topicLabel =
        resolvedAnalysis?.detectedTopic ||
        (problemText.trim() ? problemText.trim().slice(0, 64) : 'Visual Sketch & Geometry Canvas')

      const href = onBuildLiveHref
        ? onBuildLiveHref({ artifactId: id, topic: topicLabel, preset: paper })
        : `/dashboard/${userId}/class/sketch-session?tool=sketch-pad&artifactId=${encodeURIComponent(id)}&topic=${encodeURIComponent(topicLabel)}&subject=${encodeURIComponent(sketchSubject)}&preset=${encodeURIComponent(paper)}`
      router.push(href)
    } catch (err: any) {
      setLaunchError(err?.message || 'Unable to launch live explanation right now.')
      setLaunchingLive(false)
    }
  }, [
    strokes,
    problemText,
    paper,
    analysis,
    analyzedStrokeCount,
    userId,
    sketchSubject,
    persistSnapshot,
    onInsufficientTokens,
    onBuildLiveHref,
    router,
  ])

  useEffect(() => {
    onRegisterLaunch?.(handleTeachInLiveClass)
  }, [onRegisterLaunch, handleTeachInLiveClass])

  const handleExportPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = 'anaxly-sketch-pad.png'
    a.click()
  }

  const swatches = [
    { hex: '#1F3852', name: 'Prussian indigo' },
    { hex: '#255D88', name: 'Academic cobalt' },
    { hex: '#2E6347', name: 'Botanical sage' },
    { hex: '#B91C1C', name: 'Crimson ink' },
    { hex: '#FFFFFF', name: 'Chalk white' },
  ]

  return (
    <div className="space-y-4">
      <DashCard size="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Drawing tools">
            {(
              [
                { id: 'pen', label: 'Pen', icon: 'edit' },
                { id: 'highlighter', label: 'Highlight', icon: 'ink_highlighter' },
                { id: 'line', label: 'Line', icon: 'horizontal_rule' },
                { id: 'rect', label: 'Rectangle', icon: 'crop_square' },
                { id: 'circle', label: 'Circle', icon: 'radio_button_unchecked' },
                { id: 'eraser', label: 'Eraser', icon: 'ink_eraser' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tool === t.id}
                onClick={() => setTool(t.id)}
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  tool === t.id
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-base">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {swatches.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                aria-label={sw.name}
                onClick={() => setColor(sw.hex)}
                className={`h-7 w-7 cursor-pointer rounded-full border-2 ${
                  color === sw.hex ? 'border-primary ring-2 ring-accent-warm' : 'border-border-strong'
                }`}
                style={{ backgroundColor: sw.hex }}
              />
            ))}

            <label htmlFor="sketch-subject-select" className="sr-only">
              Subject
            </label>
            <select
              id="sketch-subject-select"
              value={sketchSubject}
              onChange={(e) => {
                setSketchSubject(e.target.value)
                onSubjectChange?.(e.target.value)
              }}
              className="h-9 cursor-pointer rounded-lg border border-border-subtle bg-canvas px-2.5 text-xs text-ink-primary"
            >
              <option value="Maths">Mathematics</option>
              <option value="Science">Science</option>
            </select>

            <label htmlFor="sketch-paper-select" className="sr-only">
              Canvas background
            </label>
            <select
              id="sketch-paper-select"
              value={paper}
              onChange={(e) => {
                const nextPaper = e.target.value as PaperTheme
                setPaper(nextPaper)
                onPaperChange?.(nextPaper)
              }}
              className="h-9 cursor-pointer rounded-lg border border-border-subtle bg-canvas px-2.5 text-xs text-ink-primary"
            >
              <option value="grid">Dot grid</option>
              <option value="axes">Cartesian axes</option>
              <option value="chalkboard">Chalkboard felt</option>
              <option value="plain">Plain vellum</option>
            </select>

            <label htmlFor="sketch-width-range" className="sr-only">
              Stroke thickness
            </label>
            <input
              id="sketch-width-range"
              type="range"
              min={1}
              max={8}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
              className="w-20 accent-primary cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={strokes.length === 0}
              onClick={() => {
                const last = strokes[strokes.length - 1]
                if (!last) return
                setStrokes((s) => s.slice(0, -1))
                setRedoStack((r) => [...r, last])
              }}
              className={btnGhost}
            >
              Undo
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={() => {
                const next = redoStack[redoStack.length - 1]
                if (!next) return
                setRedoStack((r) => r.slice(0, -1))
                setStrokes((s) => [...s, next])
              }}
              className={btnGhost}
            >
              Redo
            </button>
            <button
              type="button"
              onClick={() => {
                setStrokes([])
                setAnalysis(null)
                setAnalyzedStrokeCount(0)
              }}
              className={btnGhost}
            >
              Clear
            </button>
            <button type="button" onClick={handleExportPng} className={btnGhost}>
              Export PNG
            </button>
            <button type="button" onClick={handleSaveBoard} className={btnGhost}>
              Save board
            </button>
            <button
              type="button"
              disabled={launchingLive}
              onClick={() => void handleTeachInLiveClass()}
              className={`${btnPrimary} w-full sm:w-auto`}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">
                {launchingLive ? 'progress_activity' : 'record_voice_over'}
              </span>
              <span>
                {launchingLive
                  ? 'Reading sketch…'
                  : 'Teach this sketch live · 1 token/min'}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 border-t border-border-subtle pt-3 sm:grid-cols-12 sm:items-center">
          <div className="sm:col-span-9">
            <label htmlFor="sketch-problem-input" className="sr-only">
              Optional question or context for your sketch
            </label>
            <input
              id="sketch-problem-input"
              type="text"
              value={problemText}
              onChange={(e) => setProblemText(e.target.value)}
              onBlur={() => persistSnapshot(strokes)}
              placeholder="Optional: Type your question or note here — anything handwritten/drawn on the canvas is also read by AI Vision automatically."
              className="h-10 w-full rounded-lg border border-border-subtle bg-canvas px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            />
          </div>
          <p className="text-xs text-ink-muted sm:col-span-3 sm:text-right">
            1 token AI sketch scan + 1 token/min live tutor
          </p>
        </div>
      </DashCard>

      {launchError && (
        <p className="text-xs font-medium text-destructive" role="alert">
          {launchError}
        </p>
      )}
      {savedNotice && <p className="text-xs font-medium text-accent-sage">{savedNotice}</p>}
      {analysis?.problemStatement && (
        <div className="rounded-xl border border-accent-sage/30 bg-accent-sage-soft/40 px-4 py-2.5 text-xs text-ink-primary">
          <span className="font-semibold text-accent-sage">Detected from sketch: </span>
          <span>{analysis.problemStatement}</span>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-soft">
        <canvas
          ref={canvasRef}
          width={1400}
          height={720}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="aspect-[4/3] min-h-[280px] max-h-[420px] w-full cursor-crosshair touch-none block sm:aspect-auto sm:h-[540px] sm:max-h-none"
          aria-label="Interactive rough-work and geometry sketch canvas"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 9. LAST MINUTE REVISION STUDIO (Option 3 — Notes + Book + RAG, Decoupled)
 * ============================================================================ */
function LastMinuteRevisionStudio({
  userId,
  moduleId,
  artifactId,
  subject,
  data,
  loading,
}: {
  userId: string
  classLevel: string
  moduleId: string | null
  artifactId?: string | null
  subject?: string
  data: any
  loading: boolean
}) {
  if (loading) {
    return (
      <DashCard size="md" className="py-16 text-center text-sm text-ink-muted">
        Synthesizing rapid chapter sheet from your saved notes &amp; NCERT textbook excerpts…
      </DashCard>
    )
  }

  if (!data) return null

  const revParams = new URLSearchParams({ tool: 'last-minute-revision' })
  if (artifactId) revParams.set('artifactId', artifactId)
  if (data.chapterTitle) revParams.set('topic', data.chapterTitle)
  if (subject) revParams.set('subject', subject)
  const voiceRevisionHref = `/dashboard/${userId}/class/${moduleId || 'revision-session'}?${revParams.toString()}`

  return (
    <div className="space-y-6">
      <DashCard tone="primary" size="md" className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="font-editorial text-2xl text-white">
            Rapid revision: {data.chapterTitle}
          </h2>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(data.highYieldTags || []).map((t: string) => (
              <span
                key={t}
                className="rounded-md bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white"
              >
                {t}
              </span>
            ))}
          </div>
        </div>

        <Link
          href={voiceRevisionHref}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-accent-primary transition-colors hover:bg-accent-primary-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-accent-primary"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-lg">record_voice_over</span>
          <span>5-min voice revision with tutor</span>
        </Link>
      </DashCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: 60-Second Core Summary + board traps */}
        <div className="space-y-6 lg:col-span-7">
        <DashCard size="md" className="space-y-4">
          <SectionHeader
            as="h3"
            title="60-second chapter core"
            description="High-yield points distilled from NCERT textbook pages and board exam keys."
          />
          <ul className="space-y-3 text-sm leading-relaxed text-ink-primary">
            {(data.summary60s || []).map((bullet: string, i: number) => (
              <li key={i} className="flex items-start gap-3 rounded-xl border border-border-subtle bg-canvas p-3.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold tabular-nums text-white">
                  {i + 1}
                </span>
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </DashCard>

          <DashCard size="md" className="space-y-3">
            <h3 className="font-editorial text-xl text-ink-primary">Board exam pitfalls to avoid</h3>
            <ul className="list-disc space-y-2 pl-5 text-xs leading-relaxed text-ink-secondary">
              {(data.commonTraps || []).map((trap: string, i: number) => (
                <li key={i}>{trap}</li>
              ))}
            </ul>
          </DashCard>
        </div>

        {/* Right: Must-Know Formulas */}
        <div className="space-y-6 lg:col-span-5 lg:sticky lg:top-24">
          <DashCard size="md" className="space-y-3">
            <h3 className="font-editorial text-xl text-ink-primary">Formulas &amp; theorems</h3>
            <div className="space-y-2.5">
              {(data.formulasAndRules || []).map((f: any, i: number) => (
                <div key={i} className="rounded-xl border border-accent-sage/35 bg-accent-sage-soft/50 p-3 text-xs">
                  <p className="font-semibold text-accent-sage">{f.title}</p>
                  <p className="mt-1 font-medium leading-relaxed text-ink-primary">{f.expression}</p>
                </div>
              ))}
            </div>
          </DashCard>

        </div>
      </div>

      {/* Student Saved Notes + Textbook RAG References */}
      {(data.fromYourNotes || (data.textbookReferences && data.textbookReferences.length > 0)) && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {data.fromYourNotes && (
            <DashCard size="md" className="space-y-2">
              <h3 className="font-editorial text-lg text-ink-primary">From your chalkboard notes</h3>
              <div className="max-h-72 overflow-y-auto rounded-xl border border-border-subtle bg-canvas p-4">
                <NotesPreview text={data.fromYourNotes} />
              </div>
            </DashCard>
          )}
          {Array.isArray(data.textbookReferences) && data.textbookReferences.length > 0 && (
            <DashCard size="md" className="space-y-2">
              <h3 className="font-editorial text-lg text-ink-primary">Matched NCERT book sections</h3>
              <ul className="space-y-2 text-xs text-ink-secondary">
                {data.textbookReferences.map((ref: string, idx: number) => {
                  const m = /^(.*?)\s*\(p\.\s*(\d+)\)/.exec(ref)
                  return (
                    <li key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
                      <span className="text-sm text-ink-primary">{m ? m[1] : ref}</span>
                      {m && <span className="shrink-0 rounded bg-canvas-soft px-1.5 py-0.5 tabular-nums text-ink-muted">p. {m[2]}</span>}
                    </li>
                  )
                })}
              </ul>
            </DashCard>
          )}
        </div>
      )}
    </div>
  )
}

/** Renders saved chalkboard notes (light markdown) as readable text: no raw #, ** or - markers. */
function NotesPreview({ text }: { text: string }) {
  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={i} className="font-semibold text-ink-primary">{part.slice(2, -2)}</strong>
      ) : (
        <React.Fragment key={i}>{part.replace(/\*\*/g, '')}</React.Fragment>
      )
    )
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-ink-secondary">
      {text.split(/\r?\n/).map((raw, i) => {
        const line = raw.trim()
        if (!line) return null
        const h = /^(#{1,6})\s+(.*)$/.exec(line)
        if (h) {
          return (
            <p key={i} className={`${h[1].length === 1 ? 'text-base' : 'pt-2 text-sm'} font-semibold text-ink-primary`}>
              {inline(h[2])}
            </p>
          )
        }
        const b = /^[-*•]\s+(.*)$/.exec(line)
        if (b) {
          return (
            <p key={i} className="flex gap-2 pl-1">
              <span aria-hidden="true" className="text-ink-muted">•</span>
              <span>{inline(b[1])}</span>
            </p>
          )
        }
        return <p key={i}>{inline(line)}</p>
      })}
    </div>
  )
}
