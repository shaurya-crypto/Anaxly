'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  getPersistedToolArtifact,
  type PersistedToolArtifact,
} from '@/lib/tools/toolsCatalog'

interface FlashCardItem {
  front: string
  back: string
  tag?: string
  formulaOrKey?: string
}

export function FlashcardDeckClient({
  userId,
  flashcardId,
  initialArtifact,
}: {
  userId: string
  flashcardId: string
  initialArtifact: PersistedToolArtifact<any> | null
}) {
  const [artifact, setArtifact] = useState<PersistedToolArtifact<any> | null>(initialArtifact)
  const [cards, setCards] = useState<FlashCardItem[]>([])
  const [idx, setIdx] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [mastered, setMastered] = useState<Record<number, boolean>>({})

  useEffect(() => {
    if (!artifact) {
      const local = getPersistedToolArtifact<any>(userId, 'flashcards', flashcardId)
      if (local) setArtifact(local)
    }
  }, [artifact, userId, flashcardId])

  useEffect(() => {
    const rawCards = Array.isArray(artifact?.payload?.cards) ? artifact.payload.cards : []
    setCards(rawCards)
    setIdx(0)
    setFlipped(false)
    setMastered({})
  }, [artifact])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault()
        setFlipped((f) => !f)
      } else if (e.key === 'ArrowRight') {
        setIdx((i) => Math.min(cards.length - 1, i + 1))
        setFlipped(false)
      } else if (e.key === 'ArrowLeft') {
        setIdx((i) => Math.max(0, i - 1))
        setFlipped(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cards.length])

  if (!artifact || cards.length === 0) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8">
          <h1 className="font-editorial text-2xl text-ink-primary">Flashcard deck not found</h1>
          <p className="text-sm text-ink-secondary">
            Generate a flashcard deck first, then open it from your saved decks list.
          </p>
          <Link
            href={`/dashboard/${userId}/tool/flashcards`}
            className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
          >
            Back to Flash cards
          </Link>
        </div>
      </main>
    )
  }

  const card = cards[idx]
  const chapterTitle = artifact.chapterTitle || artifact.payload?.chapterTitle || artifact.title
  const subject = artifact.subject || artifact.payload?.subject || 'Subject'
  const detailing = artifact.payload?.detailing || 'standard'
  const masteredCount = Object.values(mastered).filter(Boolean).length

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-ink-primary">
      <header className="border-b border-border-subtle bg-surface px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/dashboard/${userId}/tool/flashcards`}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_back</span>
              <span>All decks</span>
            </Link>
            <div className="min-w-0">
              <p className="text-xs text-ink-muted capitalize">
                {subject} · {detailing} detail · {cards.length} cards
              </p>
              <h1 className="truncate font-editorial text-lg text-ink-primary">{chapterTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-md border border-border-subtle bg-canvas-soft px-2.5 py-1.5 font-medium tabular-nums text-ink-secondary">
              Got it: {masteredCount}/{cards.length}
            </span>
            <button
              type="button"
              onClick={() => {
                const shuffled = [...cards].sort(() => Math.random() - 0.5)
                setCards(shuffled)
                setIdx(0)
                setFlipped(false)
                setMastered({})
              }}
              className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-3 font-medium text-ink-primary hover:bg-canvas-soft"
            >
              Shuffle
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        {/* Progress bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Card {idx + 1} of {cards.length}</span>
            <span>Space to flip · Left / Right arrows to step</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
            <div
              className="h-full rounded-full bg-primary transition-all duration-200"
              style={{ width: `${Math.round(((idx + 1) / cards.length) * 100)}%` }}
            />
          </div>
        </div>

        {/* Active Study Card */}
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          className="w-full cursor-pointer rounded-2xl border border-border-subtle bg-surface p-8 text-left shadow-soft transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm sm:p-10"
        >
          <div className="mb-5 flex items-center justify-between gap-2">
            <span className="rounded-md border border-border-subtle bg-canvas-soft px-2.5 py-1 text-xs font-medium text-ink-secondary">
              {flipped ? 'Answer & key insight' : 'Prompt'}
            </span>
            {card.tag && (
              <span className="text-xs font-medium text-ink-muted">{card.tag}</span>
            )}
          </div>

          <div className="flex min-h-[190px] flex-col justify-center">
            {!flipped ? (
              <p className="font-editorial text-xl leading-relaxed text-ink-primary sm:text-2xl">
                {card.front}
              </p>
            ) : (
              <div className="space-y-4">
                <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-primary sm:text-lg">
                  {card.back}
                </p>
                {card.formulaOrKey && (
                  <div className="rounded-xl border border-border-subtle bg-canvas-soft px-4 py-2.5 font-mono text-xs text-primary">
                    {card.formulaOrKey}
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="mt-6 text-xs font-medium text-ink-muted">
            {flipped ? 'Click to see question' : 'Click to reveal answer'}
          </p>
        </button>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMastered((p) => ({ ...p, [idx]: false }))
                if (idx < cards.length - 1) {
                  setIdx((i) => i + 1)
                  setFlipped(false)
                }
              }}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border-subtle bg-surface px-4 text-xs font-medium text-ink-secondary hover:bg-canvas-soft"
            >
              Needs review
            </button>
            <button
              type="button"
              onClick={() => {
                setMastered((p) => ({ ...p, [idx]: true }))
                if (idx < cards.length - 1) {
                  setIdx((i) => i + 1)
                  setFlipped(false)
                }
              }}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-accent-sage px-4 text-xs font-semibold text-white hover:opacity-95"
            >
              Got it
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => {
                setIdx((i) => Math.max(0, i - 1))
                setFlipped(false)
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
                setFlipped(false)
              }}
              className="inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-45"
            >
              Next card
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
