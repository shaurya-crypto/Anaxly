'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ClipboardCheck,
  Eraser,
  LayoutGrid,
  Maximize2,
  Minimize2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import { markPracticeScheduleTaskDone } from '@/lib/schedule/scheduleStore'
import type { ExamProctoringTelemetry } from '@/lib/parent/parentNotifications'
import { ExamHairlineEmblem } from '@/components/exam/ExamHairlineEmblem'
import { useExamProctor } from '@/components/exam/useExamProctor'
import './examDesk.css'

export interface ExamPaperQuestion {
  id: string
  number: number
  section: string
  type: 'mcq' | 'assertion_reason' | 'vsa' | 'sa' | 'la' | 'case_study'
  marks: number
  prompt: string
  options?: string[]
  orPrompt?: string
  casePassage?: string
  subQuestions?: { label: string; prompt: string; marks: number }[]
  answer?: string
  solution?: string
  markingScheme?: string | { step: string; marks: number }[]
  pageReference?: string
}

export interface ExamPaperSection {
  id: string
  title: string
  instructions?: string
  questions: ExamPaperQuestion[]
}

export interface ExamPaperData {
  title: string
  subject: string
  classLevel: string
  totalMarks: number
  durationMinutes: number
  generalInstructions?: string[]
  sections: ExamPaperSection[]
}

interface InitialAttempt {
  remaining_seconds: number
  answers: Record<string, any>
  marked_for_review: string[]
  current_question_index: number
  status: 'in_progress' | 'submitted'
  submitted_at?: string | null
  score_percent?: number | null
  earned_marks?: number | null
  proctoring_summary?: Partial<ExamProctoringTelemetry> | null
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function stripMetaAnswers(raw?: Record<string, any> | null): Record<string, string> {
  const clean: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return clean
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('__') || typeof v !== 'string') continue
    clean[k] = v
  }
  return clean
}

export function ExamPaperClient({
  userId,
  examKey,
  examTitle,
  subject,
  classLevel,
  mode,
  paper,
  initialAttempt,
}: {
  userId: string
  examKey: string
  examTitle: string
  subject: string
  classLevel: string
  mode: 'exam' | 'practice'
  paper: ExamPaperData | null
  initialAttempt: InitialAttempt | null
}) {
  const router = useRouter()
  const durationSeconds = (paper?.durationMinutes || 180) * 60

  const flatQuestions = useMemo(() => {
    if (!paper?.sections) return []
    return paper.sections.flatMap((sec) =>
      (sec.questions || []).map((q) => ({
        ...q,
        sectionTitle: sec.title,
        sectionInstructions: sec.instructions,
      }))
    )
  }, [paper])

  const initialAnswers = useMemo(() => stripMetaAnswers(initialAttempt?.answers), [initialAttempt?.answers])

  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers)
  const [marked, setMarked] = useState<string[]>(initialAttempt?.marked_for_review || [])
  const [visitedIds, setVisitedIds] = useState<Set<string>>(() => {
    const s = new Set<string>(Object.keys(initialAnswers))
    const q0 = flatQuestions[Math.min(Math.max(0, initialAttempt?.current_question_index || 0), Math.max(0, flatQuestions.length - 1))]
    if (q0) s.add(q0.id)
    return s
  })
  const [idx, setIdx] = useState<number>(() =>
    Math.min(Math.max(0, initialAttempt?.current_question_index || 0), Math.max(0, flatQuestions.length - 1))
  )
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    typeof initialAttempt?.remaining_seconds === 'number' ? initialAttempt.remaining_seconds : durationSeconds
  )
  const [status, setStatus] = useState<'in_progress' | 'submitted'>(initialAttempt?.status || 'in_progress')
  const [hasStarted, setHasStarted] = useState<boolean>(
    () => initialAttempt?.status === 'submitted' || Object.keys(initialAnswers).length > 0
  )
  const [showCorrections, setShowCorrections] = useState<boolean>(false)
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState<boolean>(false)
  const [scoreSummary, setScoreSummary] = useState<{
    scorePercent: number
    earnedMarks: number
    totalMarks: number
    focusDelta?: number
  } | null>(() =>
    initialAttempt?.status === 'submitted' && typeof initialAttempt?.score_percent === 'number'
      ? {
          scorePercent: initialAttempt.score_percent,
          earnedMarks: Number(initialAttempt.earned_marks ?? 0),
          totalMarks: paper?.totalMarks || flatQuestions.reduce((s, q) => s + (q.marks || 1), 0),
        }
      : null
  )
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [choiceUseOr, setChoiceUseOr] = useState<Record<string, boolean>>({})

  const submitDialogRef = useRef<HTMLDialogElement | null>(null)
  const fsDialogRef = useRef<HTMLDialogElement | null>(null)

  const initialProctor =
    initialAttempt?.proctoring_summary ||
    (initialAttempt?.answers && typeof initialAttempt.answers === 'object'
      ? initialAttempt.answers.__proctoring_telemetry
      : null)

  const proctor = useExamProctor({
    active: Boolean(paper) && hasStarted && status !== 'submitted',
    isTimedExam: mode === 'exam',
    initialSummary: initialProctor,
  })

  useEffect(() => {
    const dlg = fsDialogRef.current
    if (!dlg) return
    if (proctor.fullscreenWarningOpen && hasStarted && status !== 'submitted') {
      if (!dlg.open) {
        try {
          dlg.showModal()
        } catch {}
      }
    } else if (dlg.open) {
      dlg.close()
    }
  }, [proctor.fullscreenWarningOpen, hasStarted, status])

  const latestRef = useRef({
    answers,
    marked,
    idx,
    remainingSeconds,
    status,
  })
  latestRef.current = { answers, marked, idx, remainingSeconds, status }

  const normOpt = (s: string) =>
    s.toLowerCase().replace(/^[a-d][\)\.\:\s]+/i, '').replace(/\s+/g, ' ').trim()

  const computeLocalScore = useCallback(
    (
      ansMap: Record<string, string>
    ): {
      scorePercent: number
      earnedMarks: number
      totalMarks: number
      focusDelta?: number
    } => {
      let total = 0
      let earned = 0
      for (const q of flatQuestions) {
        const marks = Math.max(1, Number(q.marks ?? 1) || 1)
        const given = (ansMap[q.id] || '').trim()
        total += marks
        if (Array.isArray(q.options) && q.options.length > 0 && q.answer) {
          const gN = normOpt(given)
          const eN = normOpt(q.answer)
          if (given && (gN === eN || (eN.length >= 2 && (gN.includes(eN) || eN.includes(gN))))) {
            earned += marks
          }
        } else if (given.length >= 12) {
          earned += Math.round(marks * 0.7)
        }
      }
      const pct = total > 0 ? Math.round((earned / total) * 100) : 0
      return { scorePercent: pct, earnedMarks: earned, totalMarks: total }
    },
    [flatQuestions]
  )

  const persistAttempt = useCallback(
    async (nextStatus?: 'in_progress' | 'submitted', useBeacon = false) => {
      if (!paper) return
      const snap = latestRef.current
      const finalStatus = nextStatus || snap.status
      const proctoring = proctor.getSummary()
      const body = JSON.stringify({
        examKey,
        examTitle: paper.title || examTitle,
        subject: paper.subject || subject,
        classLevel: paper.classLevel || classLevel,
        mode,
        durationSeconds,
        remainingSeconds: snap.remainingSeconds,
        answers: snap.answers,
        markedForReview: snap.marked,
        currentQuestionIndex: snap.idx,
        status: finalStatus,
        proctoring,
        ...(finalStatus === 'submitted'
          ? {
              questions: flatQuestions.map((q) => ({
                id: q.id,
                marks: q.marks,
                options: q.options || [],
                answer: q.answer || '',
                correctAnswer: q.answer || '',
              })),
            }
          : {}),
      })

      if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon('/api/exam/attempt', new Blob([body], { type: 'application/json' }))
        return
      }

      setSavingState('saving')
      try {
        const res = await fetch('/api/exam/attempt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        })
        const json = await res.json().catch(() => null)
        if (finalStatus === 'submitted') {
          const fallback = computeLocalScore(snap.answers)
          const resolvedPct = typeof json?.scorePercent === 'number' ? json.scorePercent : fallback.scorePercent
          const resolvedEarned = typeof json?.earnedMarks === 'number' ? json.earnedMarks : fallback.earnedMarks
          setScoreSummary({
            scorePercent: resolvedPct,
            earnedMarks: resolvedEarned,
            totalMarks: fallback.totalMarks,
            focusDelta: typeof json?.focusAward?.delta === 'number' ? json.focusAward.delta : undefined,
          })
          markPracticeScheduleTaskDone(userId, {
            examKey,
            title: paper.title || examTitle,
            subject: paper.subject || subject,
            scorePercent: resolvedPct,
          })
          if (json?.focusAward?.focusPoints != null && typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: json.focusAward.focusPoints } })
            )
          }
        }
        setSavingState('saved')
      } catch {
        setSavingState('idle')
        if (finalStatus === 'submitted') {
          const fallback = computeLocalScore(snap.answers)
          setScoreSummary(fallback)
          markPracticeScheduleTaskDone(userId, {
            examKey,
            title: paper.title || examTitle,
            subject: paper.subject || subject,
            scorePercent: fallback.scorePercent,
          })
        }
      }
    },
    [paper, proctor, examKey, examTitle, subject, classLevel, mode, durationSeconds, flatQuestions, computeLocalScore, userId]
  )

  const handleFinalSubmit = useCallback(async () => {
    submitDialogRef.current?.close()
    proctor.dismissFullscreenWarning()
    setStatus('submitted')
    setShowCorrections(false)
    await persistAttempt('submitted')
    await proctor.exitFullscreen()
  }, [persistAttempt, proctor])

  // Countdown timer for timed exams
  useEffect(() => {
    if (!paper || mode !== 'exam' || !hasStarted || status === 'submitted') return
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer)
          void handleFinalSubmit()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [paper, mode, hasStarted, status, handleFinalSubmit])

  // Periodic DB auto-save every 10 seconds + save on page hide/unload
  useEffect(() => {
    if (!paper || !hasStarted || status === 'submitted') return
    const saveTimer = setInterval(() => {
      void persistAttempt('in_progress')
    }, 10000)
    const onUnload = () => {
      void persistAttempt('in_progress', true)
    }
    window.addEventListener('pagehide', onUnload)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      clearInterval(saveTimer)
      window.removeEventListener('pagehide', onUnload)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [paper, hasStarted, status, persistAttempt])

  const jumpToQuestion = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(flatQuestions.length - 1, nextIdx))
      setIdx(clamped)
      const q = flatQuestions[clamped]
      if (q) {
        setVisitedIds((prev) => {
          if (prev.has(q.id)) return prev
          const n = new Set(prev)
          n.add(q.id)
          return n
        })
      }
      setMobilePaletteOpen(false)
      void persistAttempt()
    },
    [flatQuestions, persistAttempt]
  )

  // Keyboard navigation (`ArrowLeft` / `ArrowRight`) when not typing inside textarea/input
  useEffect(() => {
    if (!hasStarted || status === 'submitted') return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'textarea' || tag === 'input') return
      if (e.key === 'ArrowRight' && idx < flatQuestions.length - 1) {
        e.preventDefault()
        jumpToQuestion(idx + 1)
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault()
        jumpToQuestion(idx - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hasStarted, status, idx, flatQuestions.length, jumpToQuestion])

  const currentQ = flatQuestions[idx] || null
  const answeredCount = flatQuestions.filter((q) => (answers[q.id] || '').trim().length > 0).length
  const markedCount = marked.length
  const remainingCount = Math.max(0, flatQuestions.length - answeredCount)
  const returnHref = examKey.startsWith('paper-')
    ? `/dashboard/${userId}/tool/practice-paper`
    : `/dashboard/${userId}/practice`

  if (!paper) {
    return (
      <div className="exam-desk flex items-center justify-center px-4 py-12" data-anaxly-exam="true">
        <main className="w-full max-w-2xl rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-8">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--exam-border)] pb-4">
            <span className="text-sm font-medium text-[var(--exam-ink-secondary)]">
              {classLevel}, {subject}
            </span>
            <Link
              href={`/dashboard/${userId}/schedule`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--exam-border)] px-3 text-sm font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--exam-accent)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to schedule</span>
            </Link>
          </div>
          <h1 className="mt-5 font-editorial text-2xl text-[var(--exam-ink)]">{examTitle}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--exam-ink-secondary)]">
            This assessment paper is not ready yet. Return to Practice or refresh in a moment to generate it from your syllabus chapters.
          </p>
        </main>
      </div>
    )
  }

  const proctorStats = proctor.telemetry
  const totalFlags = proctor.totalFlags

  return (
    <div className="exam-desk flex flex-col" data-anaxly-exam="true">
      {/* Full-Width Sticky Exam Command Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--exam-border)] bg-[var(--exam-surface)]">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <ExamHairlineEmblem size={38} active={proctor.isFullscreen && totalFlags === 0} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--exam-ink-muted)]">
                <span>{paper.classLevel}</span>
                <span>/</span>
                <span>{paper.subject}</span>
                <span>/</span>
                <span className="tabular-nums font-medium text-[var(--exam-ink-secondary)]">
                  {paper.totalMarks} marks
                </span>
              </div>
              <h1 className="truncate font-editorial text-base font-normal text-[var(--exam-ink)] sm:text-lg">
                {paper.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {hasStarted && status !== 'submitted' && mode === 'exam' && (
              <div
                aria-label="Exam integrity status"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  totalFlags === 0
                    ? 'border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]'
                    : totalFlags <= 2
                      ? 'border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] text-[var(--exam-amber)]'
                      : 'border-[var(--exam-crimson-border)] bg-[var(--exam-crimson-soft)] text-[var(--exam-crimson)]'
                }`}
              >
                {totalFlags === 0 ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {totalFlags === 0
                    ? 'Proctored · Clean'
                    : `${totalFlags} integrity alert${totalFlags === 1 ? '' : 's'}`}
                </span>
              </div>
            )}

            {savingState === 'saving' && (
              <span className="hidden text-xs text-[var(--exam-ink-muted)] sm:inline">Saving…</span>
            )}
            {savingState === 'saved' && (
              <span className="hidden text-xs text-[var(--exam-sage)] sm:inline">Saved</span>
            )}

            {mode === 'exam' ? (
              <div
                aria-label="Time remaining"
                className={`rounded-lg border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums ${
                  remainingSeconds <= 300
                    ? 'border-[var(--exam-crimson-border)] bg-[var(--exam-crimson-soft)] text-[var(--exam-crimson)]'
                    : 'border-[var(--exam-border)] bg-[var(--exam-surface-subtle)] text-[var(--exam-ink)]'
                }`}
              >
                {formatTimer(remainingSeconds)}
              </div>
            ) : (
              <span className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--exam-ink-secondary)]">
                Untimed practice
              </span>
            )}

            {hasStarted && status !== 'submitted' && mode === 'exam' && (
              <button
                type="button"
                onClick={() =>
                  proctor.isFullscreen ? void proctor.exitFullscreen() : void proctor.enterFullscreen()
                }
                aria-label={proctor.isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-3 text-xs font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--exam-accent)]"
              >
                {proctor.isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden md:inline">
                  {proctor.isFullscreen ? 'Fullscreen on' : 'Enter fullscreen'}
                </span>
              </button>
            )}

            {hasStarted && status !== 'submitted' && (
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(true)}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-3 text-xs font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)] lg:hidden"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Questions</span>
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                await persistAttempt()
                await proctor.exitFullscreen()
                router.push(
                  examKey.startsWith('paper-')
                    ? `/dashboard/${userId}/tool/practice-paper`
                    : `/dashboard/${userId}/schedule`
                )
              }}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-3 text-xs font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--exam-accent)]"
            >
              Save &amp; exit
            </button>

            {status !== 'submitted' && hasStarted && (
              <button
                type="button"
                onClick={() => submitDialogRef.current?.showModal()}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-lg bg-[var(--exam-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--exam-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--exam-accent)]"
              >
                Submit paper
              </button>
            )}
          </div>
        </div>

        {/* Section Navigator Bar (visible while taking exam) */}
        {hasStarted && status !== 'submitted' && paper.sections.length > 0 && (
          <nav
            aria-label="Exam sections"
            className="flex w-full items-center gap-2 overflow-x-auto border-t border-[var(--exam-border)] bg-[var(--exam-canvas)] px-4 py-2 sm:px-6 lg:px-8"
          >
            <span className="shrink-0 text-xs font-medium text-[var(--exam-ink-muted)]">Sections</span>
            {paper.sections.map((sec) => {
              const firstIdx = flatQuestions.findIndex(
                (q) => q.section === sec.id || q.sectionTitle === sec.title
              )
              const active = currentQ?.sectionTitle === sec.title
              const secAnswered = sec.questions.filter((q) => (answers[q.id] || '').trim().length > 0).length
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  onClick={() => firstIdx >= 0 && jumpToQuestion(firstIdx)}
                  className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--exam-accent)] ${
                    active
                      ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                      : 'border-[var(--exam-border)] bg-[var(--exam-surface)] text-[var(--exam-ink-secondary)] hover:bg-[var(--exam-surface-subtle)]'
                  }`}
                >
                  <span>{sec.title}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active ? 'text-white/80' : 'text-[var(--exam-ink-muted)]'
                    }`}
                  >
                    {secAnswered}/{sec.questions.length}
                  </span>
                </button>
              )
            })}
          </nav>
        )}
      </header>

      {/* Live Proctoring Warning Banner */}
      {proctor.liveToast && hasStarted && status !== 'submitted' && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] px-4 py-2 text-xs font-medium text-[var(--exam-amber)] sm:px-6 lg:px-8"
        >
          <div className="flex w-full items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Proctoring log recorded: {proctor.liveToast}. This session activity is included in your parent report.</span>
            </span>
          </div>
        </div>
      )}

      {/* VIEW 1: Pre-Exam Proctored Briefing */}
      {!hasStarted && status !== 'submitted' ? (
        <main className="mx-auto flex w-full max-w-4xl flex-1 items-center px-4 py-10 sm:px-6 lg:px-8">
          <div className="w-full space-y-6 rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-6 sm:p-10">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--exam-border)] pb-6">
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-[var(--exam-ink-secondary)]">
                  {paper.classLevel}, {paper.subject}
                </p>
                <h2 className="font-editorial text-2xl font-normal text-[var(--exam-ink)] sm:text-3xl">
                  {paper.title}
                </h2>
              </div>
              <ExamHairlineEmblem size={60} active />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-4">
                <p className="text-xs text-[var(--exam-ink-muted)]">Duration</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--exam-ink)]">
                  {mode === 'exam' ? `${paper.durationMinutes} min` : 'Untimed'}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-4">
                <p className="text-xs text-[var(--exam-ink-muted)]">Maximum marks</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--exam-ink)]">
                  {paper.totalMarks} marks
                </p>
              </div>
              <div className="rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-4">
                <p className="text-xs text-[var(--exam-ink-muted)]">Questions</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--exam-ink)]">
                  {flatQuestions.length} items
                </p>
              </div>
            </div>

            {mode === 'exam' && (
              <div className="rounded-xl border border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] p-4 text-sm text-[var(--exam-ink)]">
                <p className="font-semibold text-[var(--exam-amber)]">
                  Proctored exam environment
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--exam-ink-secondary)]">
                  <li>Opens in fullscreen mode for distraction-free writing.</li>
                  <li>Tab switches, window focus drops, fullscreen exits, and browser extension overlays are recorded automatically.</li>
                  <li>Copy, paste, right-click, and developer shortcuts are disabled while the timer runs.</li>
                  <li>Both your exam score and integrity log are shared with your parent after submission.</li>
                </ul>
              </div>
            )}

            {Array.isArray(paper.generalInstructions) && paper.generalInstructions.length > 0 && (
              <ul className="list-disc space-y-1.5 rounded-xl border border-[var(--exam-border)] bg-[var(--exam-surface-subtle)]/70 p-4 pl-8 text-xs leading-relaxed text-[var(--exam-ink-secondary)]">
                {paper.generalInstructions.map((inst, i) => (
                  <li key={i}>{inst}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={async () => {
                  if (mode === 'exam') {
                    await proctor.enterFullscreen()
                  }
                  setHasStarted(true)
                }}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[var(--exam-accent)] px-6 text-sm font-semibold text-white hover:bg-[var(--exam-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--exam-accent)]"
              >
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                <span>{mode === 'exam' ? 'Enter fullscreen and start exam' : 'Start practice paper'}</span>
              </button>
              <Link
                href={returnHref}
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-5 text-sm font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)]"
              >
                Cancel
              </Link>
            </div>
          </div>
        </main>
      ) : status === 'submitted' && !showCorrections ? (
        /* VIEW 2: Submitted Score + Integrity Dispatch Report */
        (() => {
          const summary = scoreSummary || computeLocalScore(answers)
          return (
            <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
              <div className="space-y-6 rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-6 sm:p-10">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--exam-border)] pb-6">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]">
                      <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-[var(--exam-sage)]">Submitted and saved</p>
                      <h2 className="font-editorial text-2xl font-normal text-[var(--exam-ink)]">
                        {paper.title}
                      </h2>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-editorial text-4xl tabular-nums text-[var(--exam-ink)]">
                      {summary.scorePercent}%
                    </p>
                    <p className="text-xs text-[var(--exam-ink-muted)] tabular-nums">
                      {summary.earnedMarks} / {summary.totalMarks} marks · {answeredCount}/{flatQuestions.length} answered
                    </p>
                  </div>
                </div>

                {typeof summary.focusDelta === 'number' && (
                  <p className="text-sm font-medium text-[var(--exam-accent)] tabular-nums">
                    Focus Points adjustment: {summary.focusDelta >= 0 ? `+${summary.focusDelta}` : summary.focusDelta} FP
                  </p>
                )}

                {mode === 'exam' && (
                  <section
                    aria-label="Exam integrity report"
                    className="space-y-3 rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--exam-ink)]">
                        Exam integrity report (shared with parent)
                      </h3>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                          totalFlags === 0
                            ? 'border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]'
                            : 'border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] text-[var(--exam-amber)]'
                        }`}
                      >
                        Integrity score: {proctorStats.integrityScore}/100
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <div className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] p-3 text-center">
                        <p className="text-[11px] text-[var(--exam-ink-muted)]">Tab switches</p>
                        <p className="mt-1 font-mono text-base font-semibold tabular-nums">{proctorStats.tabSwitches}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] p-3 text-center">
                        <p className="text-[11px] text-[var(--exam-ink-muted)]">Focus drops</p>
                        <p className="mt-1 font-mono text-base font-semibold tabular-nums">{proctorStats.focusLosses}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] p-3 text-center">
                        <p className="text-[11px] text-[var(--exam-ink-muted)]">Fullscreen exits</p>
                        <p className="mt-1 font-mono text-base font-semibold tabular-nums">{proctorStats.fullscreenExits}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] p-3 text-center">
                        <p className="text-[11px] text-[var(--exam-ink-muted)]">Extension alerts</p>
                        <p className="mt-1 font-mono text-base font-semibold tabular-nums">{proctorStats.extensionDetections}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] p-3 text-center">
                        <p className="text-[11px] text-[var(--exam-ink-muted)]">Copy/shortcut blocks</p>
                        <p className="mt-1 font-mono text-base font-semibold tabular-nums">{proctorStats.clipboardAttempts}</p>
                      </div>
                    </div>
                  </section>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCorrections(true)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[var(--exam-accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--exam-accent-hover)]"
                  >
                    <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Review answers and marking key</span>
                  </button>
                  <Link
                    href={returnHref}
                    className="inline-flex min-h-11 items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-5 text-sm font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)]"
                  >
                    Back to practice
                  </Link>
                </div>
              </div>
            </main>
          )
        })()
      ) : status === 'submitted' && showCorrections ? (
        /* VIEW 3: Full-Width Answer Key & Corrections */
        <main className="w-full space-y-5 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-5">
              <div>
                <h2 className="font-editorial text-xl font-normal text-[var(--exam-ink)]">
                  Answer key and responses
                </h2>
                <p className="text-xs text-[var(--exam-ink-secondary)] tabular-nums">
                  Score: {(scoreSummary || computeLocalScore(answers)).scorePercent}% · {answeredCount} of {flatQuestions.length} answered
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowCorrections(false)}
                  className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-3.5 text-xs font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)]"
                >
                  Score summary
                </button>
                <Link
                  href={returnHref}
                  className="inline-flex min-h-9 items-center rounded-lg bg-[var(--exam-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--exam-accent-hover)]"
                >
                  Done
                </Link>
              </div>
            </div>

            <div className="space-y-4">
              {flatQuestions.map((q) => {
                const userAns = (answers[q.id] || '').trim()
                const isMcq = Array.isArray(q.options) && q.options.length > 0 && Boolean(q.answer)
                const isCorrectMcq =
                  isMcq &&
                  userAns.length > 0 &&
                  (normOpt(userAns) === normOpt(q.answer || '') ||
                    (normOpt(q.answer || '').length >= 2 &&
                      (normOpt(userAns).includes(normOpt(q.answer || '')) ||
                        normOpt(q.answer || '').includes(normOpt(userAns)))))
                return (
                  <article
                    key={q.id}
                    className="space-y-3 rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-6"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="exam-sheet-measure">
                        <p className="text-xs text-[var(--exam-ink-muted)]">{q.sectionTitle}</p>
                        <h3 className="mt-0.5 text-sm font-semibold leading-relaxed text-[var(--exam-ink)]">
                          Q{q.number}. {q.prompt}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold tabular-nums ${
                          !userAns
                            ? 'bg-[var(--exam-surface-subtle)] text-[var(--exam-ink-muted)]'
                            : isMcq
                              ? isCorrectMcq
                                ? 'bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]'
                                : 'bg-[var(--exam-crimson-soft)] text-[var(--exam-crimson)]'
                              : 'bg-[var(--exam-accent-soft)] text-[var(--exam-accent)]'
                        }`}
                      >
                        {!userAns
                          ? 'Unanswered'
                          : isMcq
                            ? isCorrectMcq
                              ? `Correct (+${q.marks}m)`
                              : 'Incorrect'
                            : `Attempted (${q.marks}m)`}
                      </span>
                    </div>

                    <div className="rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-3.5 text-xs">
                      <p className="font-semibold text-[var(--exam-ink-secondary)]">Your answer</p>
                      <p className="mt-1 whitespace-pre-wrap text-[var(--exam-ink)]">
                        {userAns || 'No answer written'}
                      </p>
                    </div>

                    {(q.answer || q.solution || q.markingScheme || q.pageReference) && (
                      <div className="space-y-2 rounded-xl border border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--exam-sage)]">
                            Correct answer &amp; board solution
                          </span>
                          {q.pageReference && (
                            <span className="text-[var(--exam-ink-muted)]">{q.pageReference}</span>
                          )}
                        </div>
                        {q.answer && <p className="font-semibold text-[var(--exam-ink)]">{q.answer}</p>}
                        {q.solution && (
                          <p className="whitespace-pre-wrap leading-relaxed text-[var(--exam-ink-secondary)]">
                            {q.solution}
                          </p>
                        )}
                        {Array.isArray(q.markingScheme) && q.markingScheme.length > 0 && (
                          <ul className="space-y-1 border-t border-[var(--exam-sage-border)] pt-2 text-[var(--exam-ink-secondary)]">
                            {q.markingScheme.map((m, mIdx) => (
                              <li key={mIdx} className="flex justify-between gap-3">
                                <span>• {m.step}</span>
                                <span className="shrink-0 font-mono">({m.marks}m)</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        </main>
      ) : (
        /* VIEW 4: Active Full-Width 3-Zone Proctored Exam Workspace */
        <div className="flex w-full flex-1 flex-col lg:flex-row">
          {/* Left Question Navigator Rail (Desktop fixed 288px) */}
          <aside
            aria-label="Question navigator"
            className="hidden w-72 shrink-0 border-r border-[var(--exam-border)] bg-[var(--exam-surface)] lg:flex lg:flex-col"
          >
            <div className="border-b border-[var(--exam-border)] p-4">
              <div className="flex items-center justify-between text-xs">
                <h2 className="font-semibold text-[var(--exam-ink)]">Question palette</h2>
                <span className="tabular-nums text-[var(--exam-ink-muted)]">
                  {answeredCount}/{flatQuestions.length} done
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                <div className="rounded-md border border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] px-2 py-1 text-center text-[var(--exam-sage)]">
                  {answeredCount} Answered
                </div>
                <div className="rounded-md border border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] px-2 py-1 text-center text-[var(--exam-amber)]">
                  {markedCount} Marked
                </div>
                <div className="rounded-md border border-[var(--exam-border)] bg-[var(--exam-surface-subtle)] px-2 py-1 text-center text-[var(--exam-ink-secondary)]">
                  {remainingCount} Left
                </div>
              </div>
            </div>

            <nav aria-label="Questions" className="exam-rail-scroll flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-5 gap-2">
                {flatQuestions.map((q, qIdx) => {
                  const isAns = (answers[q.id] || '').trim().length > 0
                  const isMarked = marked.includes(q.id)
                  const isVisited = visitedIds.has(q.id)
                  const isCurr = qIdx === idx
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={isCurr ? 'page' : undefined}
                      aria-label={`Question ${q.number}${isAns ? ', answered' : isMarked ? ', marked' : ''}`}
                      onClick={() => jumpToQuestion(qIdx)}
                      className={`h-9 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-[var(--exam-accent)] ${
                        isCurr
                          ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                          : isMarked
                            ? 'border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] text-[var(--exam-amber)]'
                            : isAns
                              ? 'border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]'
                              : isVisited
                                ? 'border-[var(--exam-crimson-border)] bg-[var(--exam-surface)] text-[var(--exam-ink)]'
                                : 'border-[var(--exam-border)] bg-[var(--exam-canvas)] text-[var(--exam-ink-secondary)] hover:bg-[var(--exam-surface-subtle)]'
                      }`}
                    >
                      {q.number}
                    </button>
                  )
                })}
              </div>
            </nav>

            <div className="border-t border-[var(--exam-border)] bg-[var(--exam-canvas)] p-3 text-[11px] text-[var(--exam-ink-muted)]">
              Tip: Use Left and Right arrow keys to step between questions.
            </div>
          </aside>

          {/* Main Edge-to-Edge Paper Sheet */}
          <main className="flex min-w-0 flex-1 flex-col justify-between px-4 py-6 sm:px-8 lg:px-12">
            {currentQ && (
              <div className="exam-sheet-measure mx-auto w-full space-y-6">
                <article className="space-y-5 rounded-2xl border border-[var(--exam-border)] bg-[var(--exam-surface)] p-6 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--exam-border)] pb-4">
                    <div>
                      <p className="text-xs font-medium text-[var(--exam-ink-muted)]">
                        {currentQ.sectionTitle}
                      </p>
                      <h2 className="mt-0.5 font-editorial text-xl font-normal text-[var(--exam-ink)]">
                        Question {currentQ.number} of {flatQuestions.length}
                      </h2>
                    </div>
                    <span className="rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface-subtle)] px-3 py-1 font-mono text-xs font-semibold tabular-nums text-[var(--exam-ink)]">
                      {currentQ.marks} {currentQ.marks === 1 ? 'mark' : 'marks'}
                    </span>
                  </div>

                  {currentQ.sectionInstructions && (
                    <p className="text-xs text-[var(--exam-ink-muted)]">{currentQ.sectionInstructions}</p>
                  )}

                  {currentQ.casePassage && (
                    <div className="rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-4 text-sm leading-relaxed text-[var(--exam-ink-secondary)]">
                      {currentQ.casePassage}
                    </div>
                  )}

                  {currentQ.orPrompt && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setChoiceUseOr((p) => ({ ...p, [currentQ.id]: false }))}
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          !choiceUseOr[currentQ.id]
                            ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                            : 'border-[var(--exam-border)] bg-[var(--exam-canvas)] text-[var(--exam-ink-secondary)]'
                        }`}
                      >
                        Main question
                      </button>
                      <button
                        type="button"
                        onClick={() => setChoiceUseOr((p) => ({ ...p, [currentQ.id]: true }))}
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          choiceUseOr[currentQ.id]
                            ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                            : 'border-[var(--exam-border)] bg-[var(--exam-canvas)] text-[var(--exam-ink-secondary)]'
                        }`}
                      >
                        Alternative choice (OR)
                      </button>
                    </div>
                  )}

                  <p className="whitespace-pre-wrap text-[16px] leading-[1.65] text-[var(--exam-ink)]">
                    {choiceUseOr[currentQ.id] && currentQ.orPrompt ? currentQ.orPrompt : currentQ.prompt}
                  </p>

                  {Array.isArray(currentQ.options) && currentQ.options.length > 0 && !choiceUseOr[currentQ.id] ? (
                    <div className="space-y-3 pt-1">
                      {currentQ.options.map((opt, oIdx) => {
                        const selected = answers[currentQ.id] === opt
                        const letter = String.fromCharCode(65 + oIdx)
                        return (
                          <label
                            key={oIdx}
                            className={`flex min-h-12 cursor-pointer items-start gap-3.5 rounded-xl border p-3.5 text-sm transition-colors ${
                              selected
                                ? 'border-[var(--exam-accent)] bg-[var(--exam-accent-soft)]'
                                : 'border-[var(--exam-border)] bg-[var(--exam-surface)] hover:bg-[var(--exam-canvas)]'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q-${currentQ.id}`}
                              checked={selected}
                              onChange={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))}
                              className="sr-only"
                            />
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-semibold ${
                                selected
                                  ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                                  : 'border-[var(--exam-border-strong)] bg-[var(--exam-canvas)] text-[var(--exam-ink-secondary)]'
                              }`}
                            >
                              {letter}
                            </span>
                            <span className="leading-relaxed text-[var(--exam-ink)]">{opt}</span>
                          </label>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1">
                      <label htmlFor={`ans-${currentQ.id}`} className="block text-xs font-medium text-[var(--exam-ink-secondary)]">
                        Write your response
                      </label>
                      <textarea
                        id={`ans-${currentQ.id}`}
                        rows={currentQ.marks >= 5 ? 10 : currentQ.marks >= 3 ? 7 : 4}
                        value={answers[currentQ.id] || ''}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))}
                        placeholder="Write clear steps, formula, substitution, and units…"
                        className="w-full rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-4 text-sm leading-relaxed text-[var(--exam-ink)] focus:border-[var(--exam-accent)] focus:bg-[var(--exam-surface)] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Bottom Question Action Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--exam-border)] pt-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setMarked((prev) =>
                            prev.includes(currentQ.id)
                              ? prev.filter((x) => x !== currentQ.id)
                              : [...prev, currentQ.id]
                          )
                        }
                        className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                          marked.includes(currentQ.id)
                            ? 'border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] text-[var(--exam-amber)]'
                            : 'border-[var(--exam-border)] bg-[var(--exam-surface)] text-[var(--exam-ink-secondary)] hover:bg-[var(--exam-surface-subtle)]'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{marked.includes(currentQ.id) ? 'Marked for review' : 'Mark for review'}</span>
                      </button>

                      {(answers[currentQ.id] || '').length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => {
                              const next = { ...prev }
                              delete next[currentQ.id]
                              return next
                            })
                          }
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-3 text-xs font-medium text-[var(--exam-ink-muted)] hover:text-[var(--exam-ink)]"
                        >
                          <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => jumpToQuestion(idx - 1)}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-4 text-xs font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Previous</span>
                      </button>
                      {idx < flatQuestions.length - 1 ? (
                        <button
                          type="button"
                          onClick={() => jumpToQuestion(idx + 1)}
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--exam-accent)] px-5 text-xs font-semibold text-white hover:bg-[var(--exam-accent-hover)]"
                        >
                          <span>Save and next</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => submitDialogRef.current?.showModal()}
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--exam-sage)] px-5 text-xs font-semibold text-white hover:opacity-95"
                        >
                          <span>Finish and submit</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              </div>
            )}
          </main>
        </div>
      )}

      {/* Mobile Question Navigator Drawer */}
      {mobilePaletteOpen && hasStarted && status !== 'submitted' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 lg:hidden">
          <div className="flex h-full w-80 max-w-full flex-col bg-[var(--exam-surface)] p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--exam-border)] pb-3">
              <h2 className="text-sm font-semibold text-[var(--exam-ink)]">Question palette</h2>
              <button
                type="button"
                aria-label="Close question palette"
                onClick={() => setMobilePaletteOpen(false)}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--exam-border)] text-[var(--exam-ink)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-5 gap-2 overflow-y-auto">
              {flatQuestions.map((q, qIdx) => {
                const isAns = (answers[q.id] || '').trim().length > 0
                const isMarked = marked.includes(q.id)
                const isCurr = qIdx === idx
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => jumpToQuestion(qIdx)}
                    className={`h-10 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums ${
                      isCurr
                        ? 'border-[var(--exam-accent)] bg-[var(--exam-accent)] text-white'
                        : isMarked
                          ? 'border-[var(--exam-amber-border)] bg-[var(--exam-amber-soft)] text-[var(--exam-amber)]'
                          : isAns
                            ? 'border-[var(--exam-sage-border)] bg-[var(--exam-sage-soft)] text-[var(--exam-sage)]'
                            : 'border-[var(--exam-border)] bg-[var(--exam-canvas)] text-[var(--exam-ink-secondary)]'
                    }`}
                  >
                    {q.number}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Native <dialog>: Submit Confirmation */}
      <dialog ref={submitDialogRef} aria-labelledby="submit-exam-title" className="exam-dialog">
        <h2 id="submit-exam-title" className="font-editorial text-xl font-normal text-[var(--exam-ink)]">
          Submit your exam paper?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--exam-ink-secondary)]">
          Once submitted, your answers lock and your score{mode === 'exam' ? ' and proctoring integrity report' : ''} will be recorded and shared with your parent.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--exam-border)] bg-[var(--exam-canvas)] p-3 text-center text-xs tabular-nums">
          <div>
            <p className="text-[var(--exam-ink-muted)]">Answered</p>
            <p className="mt-0.5 font-mono text-base font-semibold text-[var(--exam-sage)]">{answeredCount}</p>
          </div>
          <div>
            <p className="text-[var(--exam-ink-muted)]">Unanswered</p>
            <p className="mt-0.5 font-mono text-base font-semibold text-[var(--exam-ink)]">{remainingCount}</p>
          </div>
          <div>
            <p className="text-[var(--exam-ink-muted)]">Integrity alerts</p>
            <p className="mt-0.5 font-mono text-base font-semibold text-[var(--exam-amber)]">{totalFlags}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => submitDialogRef.current?.close()}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-4 text-sm font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)]"
          >
            Continue writing
          </button>
          <button
            type="button"
            onClick={() => void handleFinalSubmit()}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-[var(--exam-accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--exam-accent-hover)]"
          >
            Submit final answers
          </button>
        </div>
      </dialog>

      {/* Native <dialog>: Fullscreen Exited Prompt */}
      <dialog ref={fsDialogRef} aria-labelledby="fs-exit-title" className="exam-dialog">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--exam-amber)]" aria-hidden="true" />
          <div>
            <h2 id="fs-exit-title" className="font-editorial text-xl font-normal text-[var(--exam-ink)]">
              Fullscreen mode exited
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--exam-ink-secondary)]">
              This exit has been logged in your exam integrity report. Return to fullscreen to continue your exam without interruptions.
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={() => proctor.dismissFullscreenWarning()}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-[var(--exam-border)] bg-[var(--exam-surface)] px-4 text-sm font-medium text-[var(--exam-ink)] hover:bg-[var(--exam-surface-subtle)]"
          >
            Continue without fullscreen
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => void proctor.enterFullscreen()}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--exam-accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--exam-accent-hover)]"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            <span>Re-enter fullscreen</span>
          </button>
        </div>
      </dialog>
    </div>
  )
}
