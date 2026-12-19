'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import {
  CanonicalToolSlug,
  PersistedToolArtifact,
  STUDY_TOOLS_CATALOG,
  StudyToolDefinition,
  ToolCategory,
  getArtifactOpenHref,
  getToolHref,
  listPersistedToolArtifacts,
} from '@/lib/tools/toolsCatalog'
import { SectionHeader } from '../primitives'
import { getToolTokenPricing } from '@/lib/tokens/tokenPricing'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'
import { SCHOLASTIC_TONES, type ScholasticToneKey } from '@/lib/scholasticTones'

function toolCategoryTone(category: ToolCategory): ScholasticToneKey {
  if (category === 'exam') return 'plum'
  if (category === 'revision') return 'sage'
  if (category === 'visual') return 'cobalt'
  return 'amber'
}

interface ToolsHubViewProps {
  userId: string
  classLevel?: string | null
  compact?: boolean
  maxCards?: number
  onOpenTools?: () => void
  unlockComingSoon?: boolean
}

const CATEGORY_FILTERS: { id: 'all' | ToolCategory; label: string }[] = [
  { id: 'all', label: 'All tools' },
  { id: 'exam', label: 'Exam & papers' },
  { id: 'revision', label: 'Revision & cards' },
  { id: 'visual', label: 'Flowcharts & 3D' },
  { id: 'workspace', label: 'Sketch pad' },
]

export function ToolsHubView({
  userId,
  classLevel = 'Class 9',
  compact = false,
  maxCards = 3,
  onOpenTools,
  unlockComingSoon = false,
}: ToolsHubViewProps) {
  const [filter, setFilter] = useState<'all' | ToolCategory>('all')
  const [savedMap, setSavedMap] = useState<Partial<Record<CanonicalToolSlug, PersistedToolArtifact[]>>>({})
  const [benchOpen, setBenchOpen] = useState(false)

  useEffect(() => {
    let active = true
    const next: Partial<Record<CanonicalToolSlug, PersistedToolArtifact[]>> = {}
    for (const tool of STUDY_TOOLS_CATALOG) {
      next[tool.slug] = listPersistedToolArtifacts(userId, tool.slug)
    }

    const mergeAndSet = (remoteArtifacts?: PersistedToolArtifact[] | null) => {
      if (!active) return
      if (!Array.isArray(remoteArtifacts)) {
        setSavedMap(next)
        return
      }
      const merged: Partial<Record<CanonicalToolSlug, PersistedToolArtifact[]>> = {}
      for (const tool of STUDY_TOOLS_CATALOG) {
        const byId = new Map<string, PersistedToolArtifact>()
        for (const localItem of next[tool.slug] || []) {
          byId.set(localItem.id, localItem)
        }
        for (const dbItem of remoteArtifacts) {
          if (dbItem.toolSlug === tool.slug) {
            byId.set(dbItem.id, dbItem)
          }
        }
        merged[tool.slug] = Array.from(byId.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
      }
      setSavedMap(merged)
    }

    const cached = peekClientCache<{ artifacts?: PersistedToolArtifact[] }>(`tools:hub:${userId}`)
    mergeAndSet(cached?.artifacts)

    // Hydrate from DB so saved decks, flowcharts, and practice papers appear across devices
    void fetchClientCached<{ artifacts?: PersistedToolArtifact[] }>({
      key: `tools:hub:${userId}`,
      url: '/api/tools/artifacts?limit=40',
      ttlMs: 60_000,
      validate: (d) => Boolean(d && Array.isArray(d.artifacts)),
      onFresh: (d) => mergeAndSet(d?.artifacts),
    }).then((d) => {
      if (d?.artifacts) mergeAndSet(d.artifacts)
    })

    return () => {
      active = false
    }
  }, [userId])

  const heroLeft = STUDY_TOOLS_CATALOG.find((t) => t.featured === 'hero-left')!
  const heroRight = STUDY_TOOLS_CATALOG.find((t) => t.featured === 'hero-right')!

  const filteredTools = useMemo(() => {
    if (filter === 'all') return STUDY_TOOLS_CATALOG
    return STUDY_TOOLS_CATALOG.filter((t) => t.category === filter)
  }, [filter])

  const gridTools = useMemo(() => {
    if (compact) return STUDY_TOOLS_CATALOG.slice(0, maxCards)
    if (filter !== 'all') return filteredTools
    return STUDY_TOOLS_CATALOG.filter((t) => !t.featured)
  }, [compact, maxCards, filter, filteredTools])

  return (
    <section aria-labelledby="study-tools-heading" className="space-y-5">
      <SectionHeader
        title={<span id="study-tools-heading">Study tools</span>}
        action={
          compact ? (
            <Link
              href={`/dashboard/${userId}/tools`}
              onClick={(e) => {
                if (onOpenTools && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault()
                  onOpenTools()
                }
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-primary transition-colors hover:border-border-strong hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <span>All tools</span>
              <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>
            </Link>
          ) : undefined
        }
      />

      {!compact && benchOpen && (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
            <p className="text-sm font-medium text-ink-primary">
              Isometric study bench — move pointer across the nine tool blocks
            </p>
            <button
              type="button"
              onClick={() => setBenchOpen(false)}
              className="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary"
            >
              Close
            </button>
          </div>
          <iframe
            src="/tool-cards/hairline-study-bench.html"
            title="Interactive isometric study bench of nine tools"
            className="h-[380px] w-full border-0 bg-canvas"
          />
        </div>
      )}

      {!compact && (
        <div
          className="-mx-1 flex flex-nowrap items-center gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
          role="group"
          aria-label="Filter tools by category"
        >
          {CATEGORY_FILTERS.map((cat) => {
            const active = filter === cat.id
            const count =
              cat.id === 'all'
                ? STUDY_TOOLS_CATALOG.length
                : STUDY_TOOLS_CATALOG.filter((t) => t.category === cat.id).length
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(cat.id)}
                className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  active
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-xs tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-canvas-soft text-ink-muted'
                  }`}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Featured Asymmetric Split Pair on Full Tools View */}
      {!compact && filter === 'all' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ToolCard
              userId={userId}
              tool={heroLeft}
              saved={savedMap[heroLeft.slug] || []}
              featured
              unlockComingSoon={unlockComingSoon}
            />
          </div>
          <div className="lg:col-span-5">
            <ToolCard
              userId={userId}
              tool={heroRight}
              saved={savedMap[heroRight.slug] || []}
              featured
              unlockComingSoon={unlockComingSoon}
            />
          </div>
        </div>
      )}

      {/* Structured Studio Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {gridTools.map((tool, i) => {
          // A lone card on the last 3-column row stretches into a wide horizontal card.
          const wide = !compact && gridTools.length % 3 === 1 && i === gridTools.length - 1
          return (
            <div key={tool.slug} className={wide ? 'sm:col-span-2 lg:col-span-3' : undefined}>
              <ToolCard userId={userId} tool={tool} saved={savedMap[tool.slug] || []} wide={wide} unlockComingSoon={unlockComingSoon} />
            </div>
          )
        })}
      </div>
    </section>
  )
}

function ToolCard({
  userId,
  tool,
  saved,
  featured = false,
  wide = false,
  unlockComingSoon = false,
}: {
  userId: string
  tool: StudyToolDefinition
  saved: PersistedToolArtifact[]
  featured?: boolean
  wide?: boolean
  unlockComingSoon?: boolean
}) {
  const isComingSoon = Boolean(tool.comingSoon && !unlockComingSoon)
  const href = tool.slug === 'mock-test' && unlockComingSoon ? `/dashboard/${userId}/tool/mock-test` : getToolHref(userId, tool.slug)
  const latestSaved = saved[0] || null
  const pricing = getToolTokenPricing(tool.slug)
  const plural = (n: number) => `${n} ${n === 1 ? 'token' : 'tokens'}`
  const tokenLabel = isComingSoon
    ? 'Coming soon'
    : tool.slug === 'mock-test'
    ? '180 min · 80 marks'
    : tool.slug === 'sketch-pad'
    ? 'Free · scan 1 token'
    : tool.slug === 'last-minute-revision'
    ? `Free · live ${pricing.liveTokensPerMin}/min`
    : tool.slug === '3d-models'
    ? `Free · live ${pricing.liveTokensPerMin}/min`
    : `${plural(pricing.generateTokens)} · live ${pricing.liveTokensPerMin}/min`
  // Sentence case without breaking acronyms like "3D".
  const openLabel = isComingSoon
    ? 'Coming soon'
    : `Open ${tool.shortLabel.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())}`

  const catTone = SCHOLASTIC_TONES[toolCategoryTone(tool.category)]

  const cardInner = (
    <>
      {/* Artwork Frame */}
      <div
        className={`relative w-full shrink-0 overflow-hidden border-b border-border-subtle bg-canvas-soft ${
          featured
            ? 'aspect-[16/8.5] lg:aspect-auto lg:min-h-[240px] lg:flex-1'
            : wide
            ? 'aspect-[16/9] lg:aspect-[16/10] lg:w-[38%] lg:border-b-0 lg:border-r'
            : 'aspect-[16/9]'
        }`}
      >
        <Image
          src={tool.imageSrc}
          alt={tool.imageAlt}
          fill
          sizes={featured ? '(max-width: 1024px) 100vw, 45vw' : wide ? '(max-width: 1024px) 100vw, 38vw' : '(max-width: 768px) 100vw, 33vw'}
          priority={Boolean(featured)}
          className={`object-cover transition-transform duration-300 ease-out ${
            isComingSoon ? 'opacity-80 grayscale-[20%]' : 'group-hover:scale-[1.025]'
          }`}
        />
      </div>

      {/* Copy Body */}
      <div className={`flex flex-col justify-between gap-3 p-4 sm:gap-4 sm:p-5 ${featured ? '' : 'flex-1'} ${wide ? 'lg:justify-center lg:p-8' : ''}`}>
        <div className={`space-y-2 ${wide ? 'max-w-2xl' : ''}`}>
          {/* Meta row sits under the artwork so labels never fight busy illustrations */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-md border ${catTone.iconBox}`}>
                <span aria-hidden="true" className="material-symbols-outlined text-sm">
                  {tool.icon}
                </span>
              </span>
              <span className="tabular-nums">{isComingSoon ? tool.metaLabel : tool.slug === 'mock-test' ? 'Full board pattern' : tool.metaLabel}</span>
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 tabular-nums ${
                isComingSoon
                  ? 'border-border-subtle bg-canvas-soft text-ink-muted'
                  : catTone.chip
              }`}
            >
              {tokenLabel}
            </span>
          </div>
          <h3
            className={`font-editorial leading-snug text-ink-primary transition-colors ${
              isComingSoon ? '' : 'group-hover:text-primary'
            } ${featured ? 'text-xl md:text-2xl' : 'text-lg'}`}
          >
            {tool.title}
          </h3>
          <p className="text-sm leading-relaxed text-ink-secondary">{tool.description}</p>
        </div>

        <div className={`flex items-center justify-between pt-1 text-sm font-medium ${isComingSoon ? 'text-ink-muted' : 'text-primary'}`}>
          <span>{openLabel}</span>
          <span
            aria-hidden="true"
            className={`material-symbols-outlined text-lg ${
              isComingSoon ? '' : 'transition-transform duration-200 group-hover:translate-x-0.5'
            }`}
          >
            {isComingSoon ? 'schedule' : 'arrow_forward'}
          </span>
        </div>
      </div>
    </>
  )

  return (
    <div
      className={`group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_1px_2px_rgba(31,56,82,0.04)] transition-[border-color,box-shadow] duration-150 ${
        isComingSoon ? 'opacity-90' : 'hover:border-border-strong hover:shadow-soft'
      }`}
    >
      {isComingSoon ? (
        <div
          aria-disabled="true"
          className={`flex flex-1 flex-col cursor-not-allowed ${wide ? 'lg:flex-row' : ''}`}
        >
          {cardInner}
        </div>
      ) : (
        <Link
          href={href}
          className={`flex flex-1 flex-col ${wide ? 'lg:flex-row' : ''} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-warm active:scale-[0.995] transition-transform duration-100`}
        >
          {cardInner}
        </Link>
      )}

      {/* Saved / Persisted Artifact Quick Link */}
      {!isComingSoon && latestSaved && (
        <div className="flex items-center justify-between gap-2 border-t border-border-subtle bg-canvas-soft/60 px-5 py-2.5 text-xs">
          <span className="truncate text-ink-secondary">
            Recent: <span className="font-medium text-ink-primary">{latestSaved.title.replace(/^Maths:/, 'Mathematics:')}</span>
          </span>
          <Link
            href={getArtifactOpenHref(userId, tool.slug, latestSaved.id)}
            className="shrink-0 font-medium text-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm rounded"
          >
            Open ({saved.length})
          </Link>
        </div>
      )}
    </div>
  )
}
