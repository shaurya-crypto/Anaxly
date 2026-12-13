'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  getPersistedToolArtifact,
  type PersistedToolArtifact,
} from '@/lib/tools/toolsCatalog'

interface QuickQuestionCardItem {
  id: string
  question: string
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
  const [idx, setIdx] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [scratchByIdx, setScratchByIdx] = useState<Record<number, string>>({})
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
    setIdx(0)
    setRevealed(false)
    setScratchByIdx({})
    setSolvedMap({})
  }, [artifact])

  if (!artifact || cards.length === 0) {
    const saveDeckPracticeScore = async (nextMap: Record<number, 'got-it' | 'retry'>) => {
    if (savingScore || cards.length === 0) return
    setSavingScore(true)
    const count = Object.values(nextMap).filter((v) => v === 'got-it').length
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
      }
    } catch {
      // ignore offline error
    } finally {
      setSavingScore(false)
    }
  }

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
  const detailing = artifact.payload?.detailing || 'standard'
  const gotItCount = Object.values(solvedMap).filter((v) => v === 'got-it').length

  const saveDeckPracticeScore = async (nextMap: Record<number, 'got-it' | 'retry'>) => {
    if (savingScore || cards.length === 0) return
    setSavingScore(true)
    const count = Object.values(nextMap).filter((v) => v === 'got-it').length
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
      }
    } catch {
      // ignore offline error
    } finally {
      setSavingScore(false)
    }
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
                setSolvedMap((p) => ({ ...p, [idx]: 'retry' }))
                if (idx < cards.length - 1) {
                  setIdx((i) => i + 1)
                  setRevealed(false)
                }
              }}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-secondary hover:bg-canvas-soft"
            >
              Retry later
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
              {idx >= cards.length - 1 ? 'Got it & save score' : 'Got it'}
            </button>
            {savedScoreInfo && (
              <span className="text-xs font-medium text-accent-sage tabular-nums">
                Saved · {savedScoreInfo.accuracy}% ({savedScoreInfo.delta >= 0 ? `+${savedScoreInfo.delta}` : savedScoreInfo.delta} FP)
              </span>
            )}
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
    </div>
  )
}
