'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { markPracticeScheduleTaskDone } from '@/lib/schedule/scheduleStore'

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
  answers: Record<string, string>
  marked_for_review: string[]
  current_question_index: number
  status: 'in_progress' | 'submitted'
  submitted_at?: string | null
  score_percent?: number | null
  earned_marks?: number | null
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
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
      (sec.questions || []).map((q) => ({ ...q, sectionTitle: sec.title, sectionInstructions: sec.instructions }))
    )
  }, [paper])

  const [answers, setAnswers] = useState<Record<string, string>>(initialAttempt?.answers || {})
  const [marked, setMarked] = useState<string[]>(initialAttempt?.marked_for_review || [])
  const [idx, setIdx] = useState<number>(() =>
    Math.min(Math.max(0, initialAttempt?.current_question_index || 0), Math.max(0, flatQuestions.length - 1))
  )
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    typeof initialAttempt?.remaining_seconds === 'number' ? initialAttempt.remaining_seconds : durationSeconds
  )
  const [status, setStatus] = useState<'in_progress' | 'submitted'>(initialAttempt?.status || 'in_progress')
  const [hasStarted, setHasStarted] = useState<boolean>(
    () =>
      initialAttempt?.status === 'submitted' ||
      Object.keys(initialAttempt?.answers || {}).length > 0
  )
  const [showCorrections, setShowCorrections] = useState<boolean>(false)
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

  const latestRef = useRef({
    answers,
    marked,
    idx,
    remainingSeconds,
    status,
  })
  latestRef.current = { answers, marked, idx, remainingSeconds, status }

  const normOpt = (s: string) => s.toLowerCase().replace(/^[a-d][\)\.\:\s]+/i, '').replace(/\s+/g, ' ').trim()

  const computeLocalScore = useCallback(
    (ansMap: Record<string, string>): {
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
    [paper, examKey, examTitle, subject, classLevel, mode, durationSeconds, flatQuestions, computeLocalScore, userId]
  )

  // Countdown timer for timed exams (only starts once student clicks Start)
  useEffect(() => {
    if (!paper || mode !== 'exam' || !hasStarted || status === 'submitted') return
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer)
          setStatus('submitted')
          void persistAttempt('submitted')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [paper, mode, hasStarted, status, persistAttempt])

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

  const currentQ = flatQuestions[idx] || null
  const answeredCount = flatQuestions.filter((q) => (answers[q.id] || '').trim().length > 0).length

  if (!paper) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8">
          <div className="flex items-center justify-between gap-4">
            <span className="rounded-md border border-border-subtle bg-canvas-soft px-2.5 py-1 text-xs font-medium text-ink-secondary">
              {classLevel} · {subject}
            </span>
            <Link
              href={`/dashboard/${userId}/schedule`}
              className="text-sm font-medium text-primary hover:underline"
            >
              Back to schedule
            </Link>
          </div>
          <h1 className="font-editorial text-2xl text-ink-primary">{examTitle}</h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            This weekly test paper is not ready yet for your account. Refresh in a moment or return to the Practice page to generate it from this week&apos;s chapters.
          </p>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-ink-primary">
      {/* Top Exam Bar */}
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">
              {paper.classLevel} · {paper.subject} · {paper.totalMarks} Marks
            </p>
            <h1 className="truncate font-editorial text-lg text-ink-primary sm:text-xl">
              {paper.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {savingState === 'saving' && (
              <span className="text-xs text-ink-muted">Saving...</span>
            )}
            {savingState === 'saved' && (
              <span className="text-xs text-ink-muted">Saved to account</span>
            )}

            {mode === 'exam' ? (
              <div
                aria-label="Time remaining"
                className={`rounded-lg border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums ${
                  remainingSeconds <= 600
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-border-subtle bg-canvas-soft text-ink-primary'
                }`}
              >
                {formatTimer(remainingSeconds)}
              </div>
            ) : (
              <span className="rounded-lg border border-border-subtle bg-canvas-soft px-3 py-1.5 text-xs font-medium text-ink-secondary">
                No time limit
              </span>
            )}

            <button
              type="button"
              onClick={async () => {
                await persistAttempt()
                router.push(
                  examKey.startsWith('paper-')
                    ? `/dashboard/${userId}/tool/practice-paper`
                    : `/dashboard/${userId}/schedule`
                )
              }}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
            >
              Save &amp; exit
            </button>

            {status !== 'submitted' && hasStarted && (
              <button
                type="button"
                onClick={async () => {
                  setStatus('submitted')
                  setShowCorrections(false)
                  await persistAttempt('submitted')
                }}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-lg bg-primary px-3.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Submit paper
              </button>
            )}
          </div>
        </div>
      </header>

      {!hasStarted && status !== 'submitted' ? (
        <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <div className="space-y-6 rounded-2xl border border-border-subtle bg-surface p-8 shadow-soft">
            <div className="space-y-2">
              <p className="text-xs font-medium text-ink-muted">
                {paper.classLevel} · {paper.subject} · {paper.totalMarks} Marks
              </p>
              <h2 className="font-editorial text-2xl text-ink-primary">{paper.title}</h2>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {flatQuestions.length} questions · {mode === 'exam' ? `${paper.durationMinutes} minute timer starts when you click below` : 'Untimed board practice paper'}.
              </p>
            </div>
            {Array.isArray(paper.generalInstructions) && paper.generalInstructions.length > 0 && (
              <ul className="list-disc space-y-1.5 rounded-xl border border-border-subtle bg-canvas-soft/60 p-4 pl-8 text-xs text-ink-secondary">
                {paper.generalInstructions.map((inst, i) => (
                  <li key={i}>{inst}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setHasStarted(true)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">play_arrow</span>
                <span>{mode === 'exam' ? 'Start exam' : 'Start practice paper'}</span>
              </button>
              <Link
                href={examKey.startsWith('paper-') ? `/dashboard/${userId}/tool/practice-paper` : `/dashboard/${userId}/practice`}
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-ink-primary hover:bg-canvas-soft"
              >
                Back
              </Link>
            </div>
          </div>
        </main>
      ) : status === 'submitted' && !showCorrections ? (
        (() => {
          const summary = scoreSummary || computeLocalScore(answers)
          return (
            <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
              <div className="space-y-6 rounded-2xl border border-border-subtle bg-surface p-8 text-center shadow-soft">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-sage-soft text-accent-sage">
                  <span aria-hidden="true" className="material-symbols-outlined text-2xl">check_circle</span>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-accent-sage">Submitted successfully</p>
                  <h2 className="font-editorial text-4xl tabular-nums text-ink-primary">
                    {summary.scorePercent}%
                  </h2>
                  <p className="text-sm text-ink-secondary tabular-nums">
                    Estimated score: {summary.earnedMarks} / {summary.totalMarks} marks · {answeredCount} of {flatQuestions.length} questions answered
                  </p>
                  {typeof summary.focusDelta === 'number' && (
                    <p className="text-xs font-semibold text-primary tabular-nums">
                      Focus Points earned: {summary.focusDelta >= 0 ? `+${summary.focusDelta}` : summary.focusDelta} FP
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCorrections(true)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-accent-hover"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-lg">fact_check</span>
                    <span>Check answers &amp; corrections</span>
                  </button>
                  <Link
                    href={examKey.startsWith('paper-') ? `/dashboard/${userId}/tool/practice-paper` : `/dashboard/${userId}/practice`}
                    className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-ink-primary hover:bg-canvas-soft"
                  >
                    Back to practice
                  </Link>
                </div>
              </div>
            </main>
          )
        })()
      ) : status === 'submitted' && showCorrections ? (
        <main className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-5">
            <div>
              <h2 className="font-editorial text-xl text-ink-primary">Answer key &amp; your responses</h2>
              <p className="text-xs text-ink-secondary tabular-nums">
                Score: {(scoreSummary || computeLocalScore(answers)).scorePercent}% · {answeredCount} of {flatQuestions.length} answered
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowCorrections(false)}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
              >
                Back to score summary
              </button>
              <Link
                href={examKey.startsWith('paper-') ? `/dashboard/${userId}/tool/practice-paper` : `/dashboard/${userId}/practice`}
                className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3.5 text-xs font-semibold text-white hover:bg-accent-hover"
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
                <article key={q.id} className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-ink-muted">{q.sectionTitle}</p>
                      <h3 className="text-sm font-semibold text-ink-primary">
                        Q{q.number}. {q.prompt}
                      </h3>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold ${
                        !userAns
                          ? 'bg-canvas-soft text-ink-muted'
                          : isMcq
                          ? isCorrectMcq
                            ? 'bg-accent-sage-soft text-accent-sage'
                            : 'bg-destructive/10 text-destructive'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      {!userAns
                        ? 'Unanswered'
                        : isMcq
                        ? isCorrectMcq
                          ? `Correct (+${q.marks}m)`
                          : 'Needs correction'
                        : `Attempted (${q.marks}m)`}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border-subtle bg-canvas-soft/60 p-3.5 text-xs">
                    <p className="font-semibold text-ink-secondary">Your answer</p>
                    <p className="mt-1 whitespace-pre-wrap text-ink-primary">
                      {userAns || 'No answer written'}
                    </p>
                  </div>

                  {(q.answer || q.solution || q.markingScheme || q.pageReference) && (
                    <div className="space-y-2 rounded-xl border border-accent-sage/35 bg-accent-sage-soft/45 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-accent-sage">Correct answer &amp; board solution</span>
                        {q.pageReference && <span className="text-ink-muted">{q.pageReference}</span>}
                      </div>
                      {q.answer && <p className="font-semibold text-ink-primary">{q.answer}</p>}
                      {q.solution && <p className="whitespace-pre-wrap leading-relaxed text-ink-secondary">{q.solution}</p>}
                      {Array.isArray(q.markingScheme) && q.markingScheme.length > 0 && (
                        <ul className="space-y-1 border-t border-border-subtle pt-2 text-ink-secondary">
                          {q.markingScheme.map((m, mIdx) => (
                            <li key={mIdx} className="flex justify-between gap-3">
                              <span>• {m.step}</span>
                              <span className="shrink-0 font-mono">({m.marks}m)</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {typeof q.markingScheme === 'string' && q.markingScheme.trim() && (
                        <p className="border-t border-border-subtle pt-2 text-ink-secondary">{q.markingScheme}</p>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        </main>
      ) : (
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Main Question Sheet */}
        <section className="space-y-5 lg:col-span-8">
          {status === 'submitted' && (
            <div className="rounded-xl border border-accent-sage/40 bg-accent-sage-soft/50 p-4 text-sm text-ink-primary">
              Paper submitted ({answeredCount} of {flatQuestions.length} questions answered). Your responses are saved in your account.
            </div>
          )}

          {/* Section Strip */}
          <div className="flex flex-wrap gap-2">
            {paper.sections.map((sec) => {
              const firstIdx = flatQuestions.findIndex((q) => q.section === sec.id || q.sectionTitle === sec.title)
              const active = currentQ?.sectionTitle === sec.title
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    if (firstIdx >= 0) {
                      setIdx(firstIdx)
                      void persistAttempt()
                    }
                  }}
                  className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-primary bg-primary text-white'
                      : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft'
                  }`}
                >
                  {sec.title}
                </button>
              )
            })}
          </div>

          {currentQ && (
            <article className="space-y-5 rounded-2xl border border-border-subtle bg-surface p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
                <div>
                  <p className="text-xs font-medium text-ink-muted">{currentQ.sectionTitle}</p>
                  <h2 className="mt-0.5 text-base font-semibold text-ink-primary">
                    Question {currentQ.number}
                  </h2>
                </div>
                <span className="rounded-md border border-border-subtle bg-canvas-soft px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-ink-secondary">
                  {currentQ.marks} {currentQ.marks === 1 ? 'Mark' : 'Marks'}
                </span>
              </div>

              {currentQ.sectionInstructions && (
                <p className="text-xs italic text-ink-muted">{currentQ.sectionInstructions}</p>
              )}

              {currentQ.casePassage && (
                <div className="rounded-xl border border-border-subtle bg-canvas-soft/70 p-4 text-sm leading-relaxed text-ink-secondary">
                  {currentQ.casePassage}
                </div>
              )}

              {currentQ.orPrompt && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setChoiceUseOr((p) => ({ ...p, [currentQ.id]: false }))}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${
                      !choiceUseOr[currentQ.id] ? 'bg-primary text-white' : 'bg-canvas-soft text-ink-secondary'
                    }`}
                  >
                    Main question
                  </button>
                  <button
                    type="button"
                    onClick={() => setChoiceUseOr((p) => ({ ...p, [currentQ.id]: true }))}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${
                      choiceUseOr[currentQ.id] ? 'bg-primary text-white' : 'bg-canvas-soft text-ink-secondary'
                    }`}
                  >
                    OR choice
                  </button>
                </div>
              )}

              <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-primary">
                {choiceUseOr[currentQ.id] && currentQ.orPrompt ? currentQ.orPrompt : currentQ.prompt}
              </p>

              {Array.isArray(currentQ.options) && currentQ.options.length > 0 && !choiceUseOr[currentQ.id] ? (
                <div className="space-y-2.5">
                  {currentQ.options.map((opt, oIdx) => {
                    const selected = answers[currentQ.id] === opt
                    return (
                      <label
                        key={oIdx}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-colors ${
                          selected
                            ? 'border-primary bg-primary/5'
                            : 'border-border-subtle bg-surface hover:bg-canvas-soft'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${currentQ.id}`}
                          disabled={status === 'submitted'}
                          checked={selected}
                          onChange={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))}
                          className="mt-1"
                        />
                        <span className="leading-relaxed text-ink-primary">{opt}</span>
                      </label>
                    )
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor={`ans-${currentQ.id}`} className="block text-xs font-medium text-ink-muted">
                    Your answer
                  </label>
                  <textarea
                    id={`ans-${currentQ.id}`}
                    rows={currentQ.marks >= 5 ? 9 : currentQ.marks >= 3 ? 6 : 4}
                    disabled={status === 'submitted'}
                    value={answers[currentQ.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))}
                    placeholder="Write your step-by-step solution here..."
                    className="w-full rounded-xl border border-border-subtle bg-canvas-soft/40 p-3.5 text-sm leading-relaxed text-ink-primary focus:border-primary focus:bg-surface focus:outline-none"
                  />
                </div>
              )}

              {status === 'submitted' &&
                (currentQ.solution || currentQ.answer || currentQ.pageReference || currentQ.markingScheme) && (
                  <div className="space-y-3 rounded-xl border border-border-subtle bg-canvas-soft/75 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                        Board solution &amp; marking scheme
                      </span>
                      {currentQ.pageReference && (
                        <span className="rounded-md border border-border-subtle bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-secondary">
                          {currentQ.pageReference}
                        </span>
                      )}
                    </div>
                    {currentQ.answer && (
                      <p className="font-medium text-ink-primary">
                        Answer: <span className="text-secondary">{currentQ.answer}</span>
                      </p>
                    )}
                    {currentQ.solution && (
                      <p className="whitespace-pre-wrap leading-relaxed text-ink-secondary">
                        {currentQ.solution}
                      </p>
                    )}
                    {Array.isArray(currentQ.markingScheme) && currentQ.markingScheme.length > 0 && (
                      <ul className="space-y-1 border-t border-border-subtle pt-2.5 text-xs text-ink-secondary">
                        {currentQ.markingScheme.map((m, mIdx) => (
                          <li key={mIdx} className="flex items-start justify-between gap-3">
                            <span>• {m.step}</span>
                            <span className="shrink-0 font-mono text-ink-muted">({m.marks}m)</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {typeof currentQ.markingScheme === 'string' && currentQ.markingScheme.trim() && (
                      <p className="border-t border-border-subtle pt-2.5 text-xs text-ink-secondary">
                        {currentQ.markingScheme}
                      </p>
                    )}
                  </div>
                )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
                <button
                  type="button"
                  disabled={status === 'submitted'}
                  onClick={() =>
                    setMarked((prev) =>
                      prev.includes(currentQ.id) ? prev.filter((x) => x !== currentQ.id) : [...prev, currentQ.id]
                    )
                  }
                  className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-secondary hover:bg-canvas-soft disabled:opacity-50"
                >
                  {marked.includes(currentQ.id) ? 'Marked for review' : 'Mark for review'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      setIdx((i) => Math.max(0, i - 1))
                      void persistAttempt()
                    }}
                    className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-ink-primary hover:bg-canvas-soft disabled:opacity-45"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={idx >= flatQuestions.length - 1}
                    onClick={() => {
                      setIdx((i) => Math.min(flatQuestions.length - 1, i + 1))
                      void persistAttempt()
                    }}
                    className="inline-flex min-h-9 cursor-pointer items-center rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-45"
                  >
                    Save &amp; next
                  </button>
                </div>
              </div>
            </article>
          )}
        </section>

        {/* Right Question Palette */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between text-xs">
              <h2 className="font-semibold text-ink-primary">Question palette</h2>
              <span className="tabular-nums text-ink-muted">
                {answeredCount}/{flatQuestions.length} answered
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {flatQuestions.map((q, qIdx) => {
                const isAns = (answers[q.id] || '').trim().length > 0
                const isMarked = marked.includes(q.id)
                const isCurr = qIdx === idx
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setIdx(qIdx)
                      void persistAttempt()
                    }}
                    className={`h-9 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums transition-colors ${
                      isCurr
                        ? 'border-primary bg-primary text-white'
                        : isMarked
                        ? 'border-amber-400 bg-amber-50 text-amber-800'
                        : isAns
                        ? 'border-accent-sage/60 bg-accent-sage-soft text-ink-primary'
                        : 'border-border-subtle bg-canvas-soft text-ink-secondary hover:bg-surface'
                    }`}
                  >
                    {q.number}
                  </button>
                )
              })}
            </div>
          </div>
        </aside>
      </main>
      )}
    </div>
  )
}
