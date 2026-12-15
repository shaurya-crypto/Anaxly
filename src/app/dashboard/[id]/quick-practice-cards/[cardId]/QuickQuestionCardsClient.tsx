'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  getPersistedToolArtifact,
  type PersistedToolArtifact,
} from '@/lib/tools/toolsCatalog'
import { markPracticeScheduleTaskDone } from '@/lib/schedule/scheduleStore'

interface QuickQuestionCardItem {
  id: string
  question: string
  options?: string[]
  answer: string
  marks?: number
  topicTag?: string
  timeLimitSec?: number
  markingKey?: string[]
}

export function QuickQuestionCardsClient({
  userId,
  cardId,
  initialArtifact,
}: {
  userId: string
  cardId: string
  initialArtifact: PersistedToolArtifact<any> | null
}) {
  const [artifact, setArtifact] = useState<PersistedToolArtifact<any> | null>(initialArtifact)
  const [cards, setCards] = useState<QuickQuestionCardItem[]>([])
  const [started, setStarted] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [showCorrections, setShowCorrections] = useState(false)
  const [idx, setIdx] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [scratchByIdx, setScratchByIdx] = useState<Record<number, string>>({})
  const [selectedOptions, setSelectedOptions] = useState<Record<number, string>>({})
  const [solvedMap, setSolvedMap] = useState<Record<number, 'got-it' | 'retry'>>({})
  const [savedScoreInfo, setSavedScoreInfo] = useState<{ accuracy: number; delta: number } | null>(null)
  const [savingScore, setSavingScore] = useState(false)

  useEffect(() => {
    if (!artifact) {
      const local = getPersistedToolArtifact<any>(userId, 'quick-practice-cards', cardId)
      if (local) setArtifact(local)
    }
  }, [artifact, userId, cardId])

  useEffect(() => {
    const rawCards = Array.isArray(artifact?.payload?.cards) ? artifact.payload.cards : []
    setCards(rawCards)
    setStarted(false)
    setCompleted(false)
    setShowCorrections(false)
    setIdx(0)
    setRevealed(false)
    setScratchByIdx({})
    setSelectedOptions({})
    setSolvedMap({})
  }, [artifact])

  if (!artifact || cards.length === 0) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8">
          <h1 className="font-editorial text-2xl text-ink-primary">Quick practice deck not found</h1>
          <p className="text-sm text-ink-secondary">
            Generate a quick question-and-answer deck first, then open it from your saved cards.
          </p>
          <Link
            href={`/dashboard/${userId}/tool/quick-practice-cards`}
            className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
          >
            Back to Quick practice cards
          </Link>
        </div>
      </main>
    )
  }

  const card = cards[idx]
  const chapterTitle = artifact.chapterTitle || artifact.payload?.chapterTitle || artifact.title
  const subject = artifact.subject || artifact.payload?.subject || 'Subject'
  const gotItCount = Object.values(solvedMap).filter((v) => v === 'got-it').length
  const mcqCount = cards.filter((c) => Array.isArray(c.options) && c.options.length > 0).length
  const normalizeOpt = (s: string) => s.toLowerCase().replace(/^[a-d][\)\.\:\s]+/i, '').replace(/\s+/g, ' ').trim()

  const saveDeckPracticeScore = async (nextMap: Record<number, 'got-it' | 'retry'>) => {
    if (cards.length === 0) return
    setCompleted(true)
    const count = Object.values(nextMap).filter((v) => v === 'got-it').length
    const localAccuracy = Math.round((count / cards.length) * 100)
    markPracticeScheduleTaskDone(userId, { title: chapterTitle, subject, scorePercent: localAccuracy })
    if (savingScore) return
    setSavingScore(true)
    try {
      const res = await fetch('/api/focus/practice-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId,
          title: chapterTitle,
          gotItCount: count,
          totalCount: cards.length,
        }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        setSavedScoreInfo({ accuracy: json.accuracy, delta: json.delta })
        if (json.focusPoints != null && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: json.focusPoints } }))
        }
      } else {
        setSavedScoreInfo({ accuracy: localAccuracy, delta: 0 })
      }
    } catch {
      setSavedScoreInfo({ accuracy: localAccuracy, delta: 0 })
    } finally {
      setSavingScore(false)
    }
  }

  const handleSelectOption = (opt: string) => {
    if (revealed) return
    setSelectedOptions((p) => ({ ...p, [idx]: opt }))
    const right =
      normalizeOpt(opt) === normalizeOpt(card.answer) ||
      normalizeOpt(card.answer).includes(normalizeOpt(opt))
    setSolvedMap((p) => ({ ...p, [idx]: right ? 'got-it' : 'retry' }))
    setRevealed(true)
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-ink-primary">
      <header className="border-b border-border-subtle bg-surface px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/dashboard/${userId}/tool/quick-practice-cards`}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_back</span>
              <span>All decks</span>
            </Link>
            <div className="min-w-0">
              <h1 className="truncate font-editorial text-lg text-ink-primary">{chapterTitle}</h1>
            </div>
          </div>

          <span className="rounded-md border border-border-subtle bg-canvas-soft px-3 py-1.5 text-xs font-medium tabular-nums text-ink-secondary">
            Solved: {gotItCount}/{cards.length}
          </span>
        </div>
      </header>

      {!started ? (
        <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <div className="space-y-5 rounded-2xl border border-border-subtle bg-surface p-8 shadow-soft">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink-muted">{subject} · Quick practice</p>
              <h2 className="font-editorial text-2xl text-ink-primary">{chapterTitle}</h2>
              <p className="text-sm text-ink-secondary">
                {cards.length} exam-focused questions
                {mcqCount > 0 ? ` (${mcqCount} MCQ + ${cards.length - mcqCount} rapid questions)` : ''}. Click Start practice when ready.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStarted(true)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">play_arrow</span>
              <span>Start practice</span>
            </button>
          </div>
        </main>
      ) : completed ? (
        <main className="mx-auto max-w-3xl space-y-5 px-4 py-10 sm:px-6">
          <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8 text-center shadow-soft">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-sage-soft text-accent-sage">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl">check_circle</span>
            </div>
            <p className="text-xs font-semibold text-accent-sage">Practice completed</p>
            <h2 className="font-editorial text-4xl tabular-nums text-ink-primary">
              {savedScoreInfo?.accuracy ?? Math.round((gotItCount / cards.length) * 100)}%
            </h2>
            <p className="text-sm text-ink-secondary tabular-nums">
              {gotItCount} of {cards.length} correct
              {savedScoreInfo && savedScoreInfo.delta !== 0
                ? ` · ${savedScoreInfo.delta >= 0 ? `+${savedScoreInfo.delta}` : savedScoreInfo.delta} Focus Points`
                : ''}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCorrections((v) => !v)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <span>{showCorrections ? 'Hide answers & corrections' : 'Check answers & corrections'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompleted(false)
                  setShowCorrections(false)
                  setIdx(0)
                  setRevealed(false)
                  setSelectedOptions({})
                  setSolvedMap({})
                }}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
              >
                Retry deck
              </button>
            </div>
          </div>

          {showCorrections && (
            <div className="space-y-3">
              {cards.map((c, cIdx) => {
                const chosen = selectedOptions[cIdx] || scratchByIdx[cIdx] || ''
                const wasRight = solvedMap[cIdx] === 'got-it'
                return (
                  <article key={c.id || cIdx} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-ink-primary">
                        Q{cIdx + 1}. {c.question}
                      </p>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                          wasRight ? 'bg-accent-sage-soft text-accent-sage' : 'bg-destructive/10 text-destructive'
                        }`}
                      >
                        {wasRight ? 'Correct' : 'Review'}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      <span className="font-semibold">Your answer: </span>
                      {chosen || 'Not recorded'}
                    </p>
                    <p className="text-xs text-accent-sage">
                      <span className="font-semibold">Correct answer: </span>
                      {c.answer}
                    </p>
                    {Array.isArray(c.markingKey) && c.markingKey.length > 0 && (
                      <ul className="space-y-0.5 border-t border-border-subtle pt-2 text-xs text-ink-muted">
                        {c.markingKey.map((step, sIdx) => (
                          <li key={sIdx}>• {step}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </main>
      ) : (
        <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
          {/* Progress */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Question {idx + 1} of {cards.length}</span>
              {card.topicTag && <span>{card.topicTag}</span>}
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
              <div
                className="h-full rounded-full bg-primary transition-all duration-200"
                style={{ width: `${Math.round(((idx + 1) / cards.length) * 100)}%` }}
              />
            </div>
          </div>

          {/* Question Card */}
          <article className="space-y-5 rounded-2xl border border-border-subtle bg-surface p-7 shadow-soft sm:p-8">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-md border border-border-subtle bg-canvas-soft px-2.5 py-1 text-xs font-medium text-ink-secondary">
                Exam question
              </span>
              <span className="font-mono text-xs font-medium text-ink-muted">
                {card.marks ? `${card.marks} Marks` : 'Rapid check'}
              </span>
            </div>

            <p className="whitespace-pre-wrap font-editorial text-lg leading-relaxed text-ink-primary sm:text-xl">
              {card.question}
            </p>

            {Array.isArray(card.options) && card.options.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {card.options.map((opt, oIdx) => {
                  const chosen = selectedOptions[idx] === opt
                  const rightOpt =
                    normalizeOpt(opt) === normalizeOpt(card.answer) ||
                    normalizeOpt(card.answer).includes(normalizeOpt(opt))
                  let cls = 'border-border-subtle bg-canvas-soft/40 text-ink-primary hover:border-border-strong'
                  if (revealed) {
                    if (rightOpt) cls = 'border-accent-sage bg-accent-sage-soft text-accent-sage font-medium'
                    else if (chosen) cls = 'border-destructive bg-destructive/10 text-destructive'
                  }
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      disabled={revealed}
                      onClick={() => handleSelectOption(opt)}
                      className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      <span className="font-mono text-xs font-semibold opacity-70">{String.fromCharCode(65 + oIdx)}.</span>
                      <span>{opt}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor="quick-scratch" className="block text-xs font-medium text-ink-muted">
                  Your rough answer (optional)
                </label>
                <textarea
                  id="quick-scratch"
                  rows={3}
                  value={scratchByIdx[idx] || ''}
                  onChange={(e) => setScratchByIdx((p) => ({ ...p, [idx]: e.target.value }))}
                  placeholder="Jot down formula, steps, or final value before revealing..."
                  className="w-full rounded-xl border border-border-subtle bg-canvas-soft/40 p-3 text-sm text-ink-primary focus:border-primary focus:bg-surface focus:outline-none"
                />
              </div>
            )}

            {!revealed ? (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Show answer &amp; marking scheme
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-border-subtle bg-canvas-soft/80 p-5 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Answer &amp; marking key
                </p>
                <p className="whitespace-pre-wrap font-medium leading-relaxed text-ink-primary">
                  {card.answer}
                </p>
                {Array.isArray(card.markingKey) && card.markingKey.length > 0 && (
                  <ul className="space-y-1 border-t border-border-subtle pt-3 text-xs text-ink-secondary">
                    {card.markingKey.map((step, sIdx) => (
                      <li key={sIdx}>• {step}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>

          {/* Bottom Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextMap: Record<number, 'got-it' | 'retry'> = { ...solvedMap, [idx]: 'retry' }
                  setSolvedMap(nextMap)
                  if (idx < cards.length - 1) {
                    setIdx((i) => i + 1)
                    setRevealed(false)
                  } else {
                    void saveDeckPracticeScore(nextMap)
                  }
                }}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-secondary hover:bg-canvas-soft"
              >
                {idx >= cards.length - 1 ? 'Needs review & finish' : 'Retry later'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextMap: Record<number, 'got-it' | 'retry'> = { ...solvedMap, [idx]: 'got-it' }
                  setSolvedMap(nextMap)
                  if (idx < cards.length - 1) {
                    setIdx((i) => i + 1)
                    setRevealed(false)
                  } else {
                    void saveDeckPracticeScore(nextMap)
                  }
                }}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-accent-sage px-4 text-xs font-semibold text-white hover:opacity-95"
              >
                {idx >= cards.length - 1 ? 'Finish & see score' : 'Got it'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => {
                  setIdx((i) => Math.max(0, i - 1))
                  setRevealed(false)
                }}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-primary hover:bg-canvas-soft disabled:opacity-45"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={idx >= cards.length - 1}
                onClick={() => {
                  setIdx((i) => Math.min(cards.length - 1, i + 1))
                  setRevealed(false)
                }}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-45"
              >
                Next question
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  )
}
