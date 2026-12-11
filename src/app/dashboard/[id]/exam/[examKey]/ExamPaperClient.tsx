'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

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
      })

      if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon('/api/exam/attempt', new Blob([body], { type: 'application/json' }))
        return
      }

      setSavingState('saving')
      try {
        await fetch('/api/exam/attempt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        })
        setSavingState('saved')
      } catch {
        setSavingState('idle')
      }
    },
    [paper, examKey, examTitle, subject, classLevel, mode, durationSeconds]
  )

  // Countdown timer for 3-hour timed exams
  useEffect(() => {
    if (!paper || mode !== 'exam' || status === 'submitted') return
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
  }, [paper, mode, status, persistAttempt])

  // Periodic DB auto-save every 10 seconds + save on page hide/unload
  useEffect(() => {
    if (!paper || status === 'submitted') return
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
  }, [paper, status, persistAttempt])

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
            This exam hall is ready for your board-pattern paper. Add the generated JSON paper at{' '}
            <code className="rounded bg-canvas-soft px-1.5 py-0.5 font-mono text-xs text-ink-primary">
              public/mock_papers/{examKey}.json
            </code>{' '}
            and refresh to begin. All answers and remaining time auto-save to your account so you can pause and resume anytime.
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

            {status !== 'submitted' && (
              <button
                type="button"
                onClick={async () => {
                  setStatus('submitted')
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
    </div>
  )
}
