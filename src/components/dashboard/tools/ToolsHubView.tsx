'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  CanonicalToolSlug,
  PersistedToolArtifact,
  STUDY_TOOLS_CATALOG,
  StudyToolDefinition,
  ToolCategory,
  getToolHref,
  listPersistedToolArtifacts,
} from '@/lib/tools/toolsCatalog'
import { SectionHeader } from '../primitives'
import { getToolTokenPricing } from '@/lib/tokens/tokenPricing'

interface ToolsHubViewProps {
  userId: string
  classLevel?: string | null
  compact?: boolean
  maxCards?: number
  onOpenTools?: () => void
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
}: ToolsHubViewProps) {
  const [filter, setFilter] = useState<'all' | ToolCategory>('all')
  const [savedMap, setSavedMap] = useState<Partial<Record<CanonicalToolSlug, PersistedToolArtifact[]>>>({})
  const [benchOpen, setBenchOpen] = useState(false)

  useEffect(() => {
    const next: Partial<Record<CanonicalToolSlug, PersistedToolArtifact[]>> = {}
    for (const tool of STUDY_TOOLS_CATALOG) {
      next[tool.slug] = listPersistedToolArtifacts(userId, tool.slug)
    }
    setSavedMap(next)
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
        description={
          compact
            ? undefined
            : `${classLevel || 'CBSE'} exam and visual workspaces`
        }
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
          ) : (
            <button
              type="button"
              onClick={() => setBenchOpen((v) => !v)}
              aria-expanded={benchOpen}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">deployed_code</span>
              <span>{benchOpen ? 'Hide interactive desk' : 'Interactive desk figure'}</span>
            </button>
          )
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
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter tools by category">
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
                className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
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
            />
          </div>
          <div className="lg:col-span-5">
            <ToolCard
              userId={userId}
              tool={heroRight}
              saved={savedMap[heroRight.slug] || []}
              featured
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
              <ToolCard userId={userId} tool={tool} saved={savedMap[tool.slug] || []} wide={wide} />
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
}: {
  userId: string
  tool: StudyToolDefinition
  saved: PersistedToolArtifact[]
  featured?: boolean
  wide?: boolean
}) {
  const href = getToolHref(userId, tool.slug)
  const latestSaved = saved[0] || null
  const pricing = getToolTokenPricing(tool.slug)
  const plural = (n: number) => `${n} ${n === 1 ? 'token' : 'tokens'}`
  const tokenLabel =
    tool.slug === 'sketch-pad'
      ? 'Free · scan 1 token'
      : tool.slug === '3d-models'
      ? `Free · live ${pricing.liveTokensPerMin}/min`
      : `${plural(pricing.generateTokens)} · live ${pricing.liveTokensPerMin}/min`
  // Sentence case without breaking acronyms like "3D".
  const openLabel = `Open ${tool.shortLabel.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())}`

  return (
    <div className="group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_1px_2px_rgba(31,56,82,0.04)] transition-[border-color,box-shadow] duration-150 hover:border-border-strong hover:shadow-soft">
      <Link
        href={href}
        className={`flex flex-1 flex-col ${wide ? 'lg:flex-row' : ''} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-warm active:scale-[0.995] transition-transform duration-100`}
      >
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
          <img
            src={tool.imageSrc}
            alt={tool.imageAlt}
            loading={featured ? 'eager' : 'lazy'}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]"
          />
        </div>

        {/* Copy Body */}
        <div className={`flex flex-col justify-between gap-4 p-5 ${featured ? '' : 'flex-1'} ${wide ? 'lg:justify-center lg:p-8' : ''}`}>
          <div className={`space-y-2 ${wide ? 'max-w-2xl' : ''}`}>
            {/* Meta row sits under the artwork so labels never fight busy illustrations */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="material-symbols-outlined text-sm text-primary">
                  {tool.icon}
                </span>
                <span className="tabular-nums">{tool.metaLabel}</span>
              </span>
              <span className="rounded-md bg-canvas-soft px-2 py-0.5 tabular-nums text-ink-secondary">{tokenLabel}</span>
            </div>
            <h3 className={`font-editorial leading-snug text-ink-primary group-hover:text-primary transition-colors ${featured ? 'text-xl md:text-2xl' : 'text-lg'}`}>
              {tool.title}
            </h3>
            <p className="text-sm leading-relaxed text-ink-secondary">{tool.description}</p>
          </div>

          <div className="flex items-center justify-between pt-1 text-sm font-medium text-primary">
            <span>{openLabel}</span>
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-lg transition-transform duration-200 group-hover:translate-x-0.5"
            >
              arrow_forward
            </span>
          </div>
        </div>
      </Link>

      {/* Saved / Persisted Artifact Quick Link */}
      {latestSaved && (
        <div className="flex items-center justify-between gap-2 border-t border-border-subtle bg-canvas-soft/60 px-5 py-2.5 text-xs">
          <span className="truncate text-ink-secondary">
            Recent: <span className="font-medium text-ink-primary">{latestSaved.title.replace(/^Maths:/, 'Mathematics:')}</span>
          </span>
          <Link
            href={getToolHref(userId, tool.slug, latestSaved.id)}
            className="shrink-0 font-medium text-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm rounded"
          >
            Resume ({saved.length})
          </Link>
        </div>
      )}
    </div>
  )
}
