'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  getPersistedToolArtifact,
  type PersistedToolArtifact,
} from '@/lib/tools/toolsCatalog'
import { applyMermaidStepAnimation, quoteMermaidLabel, renderMermaidToSvg } from '@/lib/mermaidRenderer'

interface FlowNode {
  id: string
  label: string
  detail?: string
  role?: 'focal' | 'standard' | 'outcome'
  row?: number
  col?: number
}

interface FlowEdge {
  from: string
  to: string
  label?: string
}

function buildMermaidFromNodesEdges(nodes: FlowNode[], edges: FlowEdge[], limit?: number): string {
  const slice = typeof limit === 'number' ? nodes.slice(0, Math.max(1, limit)) : nodes
  const visibleIds = new Set(slice.map((n) => n.id))
  const lines: string[] = ['flowchart TD']
  for (const n of slice) {
    const cleanId = String(n.id).replace(/[^a-zA-Z0-9_]/g, '_') || 'n0'
    const text = n.detail ? `${n.label} — ${n.detail}` : n.label
    lines.push(`  ${cleanId}[${quoteMermaidLabel(text)}]`)
  }
  for (const e of edges) {
    if (!visibleIds.has(e.from) || !visibleIds.has(e.to)) continue
    const f = String(e.from).replace(/[^a-zA-Z0-9_]/g, '_')
    const t = String(e.to).replace(/[^a-zA-Z0-9_]/g, '_')
    if (e.label) {
      lines.push(`  ${f} -->|${quoteMermaidLabel(e.label)}| ${t}`)
    } else {
      lines.push(`  ${f} --> ${t}`)
    }
  }
  return lines.join('\n')
}

export function FlowchartFullScreenClient({
  userId,
  flowchartId,
  initialArtifact,
  teachModuleId,
}: {
  userId: string
  flowchartId: string
  initialArtifact: PersistedToolArtifact<any> | null
  teachModuleId: string | null
}) {
  const [artifact, setArtifact] = useState<PersistedToolArtifact<any> | null>(initialArtifact)
  const [svgMarkup, setSvgMarkup] = useState<string>('')
  const [svgDims, setSvgDims] = useState<{ width: number; height: number } | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [zoom, setZoom] = useState<number>(1)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [visibleSteps, setVisibleSteps] = useState<number | null>(null)
  const [animating, setAnimating] = useState(false)
  const [animTotalSteps, setAnimTotalSteps] = useState(0)
  const [drawerOpen, setDrawerOpen] = useState(true)
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const svgContainerRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(zoom)
  const panRef = useRef(pan)
  const userAdjustedZoomRef = useRef(false)
  zoomRef.current = zoom
  panRef.current = pan

  const fitToViewport = useCallback((dims?: { width: number; height: number } | null) => {
    const el = viewportRef.current
    const target = dims || svgDims
    if (!el || !target || target.width <= 0 || target.height <= 0) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const pad = 72
    const availW = Math.max(240, el.clientWidth - pad)
    const availH = Math.max(200, el.clientHeight - pad)
    const fitScale = Math.min(availW / target.width, availH / target.height, 1.35)
    const clamped = Math.min(3.5, Math.max(0.25, Number(fitScale.toFixed(2))))
    setZoom(clamped)
    setPan({ x: 0, y: 0 })
  }, [svgDims])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      userAdjustedZoomRef.current = true
      const rect = el.getBoundingClientRect()
      const cx = e.clientX - rect.left - rect.width / 2
      const cy = e.clientY - rect.top - rect.height / 2

      const prevZoom = zoomRef.current
      const factor = Math.exp(-e.deltaY * 0.0018)
      const nextZoom = Math.min(3.5, Math.max(0.25, Number((prevZoom * factor).toFixed(3))))
      if (nextZoom === prevZoom) return

      const ratio = nextZoom / prevZoom
      const prevPan = panRef.current
      setZoom(nextZoom)
      setPan({
        x: cx - (cx - prevPan.x) * ratio,
        y: cy - (cy - prevPan.y) * ratio,
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (!artifact) {
      const local = getPersistedToolArtifact<any>(userId, 'chapter-flowcharts', flowchartId)
      if (local) setArtifact(local)
    }
  }, [artifact, userId, flowchartId])

  const payload = artifact?.payload || {}
  const nodes: FlowNode[] = useMemo(
    () => (Array.isArray(payload.nodes) ? payload.nodes : []),
    [payload.nodes]
  )
  const edges: FlowEdge[] = useMemo(
    () => (Array.isArray(payload.edges) ? payload.edges : []),
    [payload.edges]
  )

  const activeMermaidCode = useMemo(() => {
    if (typeof payload.chalkboardSyntax === 'string' && payload.chalkboardSyntax.trim()) {
      return payload.chalkboardSyntax
    }
    if (nodes.length > 0) {
      return buildMermaidFromNodesEdges(nodes, edges)
    }
    return ''
  }, [nodes, edges, payload.chalkboardSyntax])

  useEffect(() => {
    if (!activeMermaidCode) return
    let cancelled = false
    setRenderError(null)
    renderMermaidToSvg(activeMermaidCode)
      .then((res) => {
        if (cancelled) return
        setSvgMarkup(res.svg)
        const dims = { width: res.width, height: res.height }
        setSvgDims(dims)
        if (!userAdjustedZoomRef.current) {
          fitToViewport(dims)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (nodes.length > 0) {
            renderMermaidToSvg(buildMermaidFromNodesEdges(nodes, edges))
              .then((res2) => {
                if (cancelled) return
                setSvgMarkup(res2.svg)
                const dims2 = { width: res2.width, height: res2.height }
                setSvgDims(dims2)
                if (!userAdjustedZoomRef.current) {
                  fitToViewport(dims2)
                }
              })
              .catch(() => {
                if (!cancelled) setRenderError(err?.message || 'Could not render flowchart SVG.')
              })
          } else {
            setRenderError(err?.message || 'Could not render flowchart SVG.')
          }
        }
      })
    return () => {
      cancelled = true
    }
  }, [activeMermaidCode, nodes, edges, fitToViewport])

  // Apply non-destructive DOM animation over rendered SVG
  useEffect(() => {
    if (!svgMarkup) return
    const count = applyMermaidStepAnimation(svgContainerRef.current, animating ? visibleSteps : null)
    if (count > 0 && count !== animTotalSteps) {
      setAnimTotalSteps(count)
    }
  }, [svgMarkup, animating, visibleSteps, animTotalSteps])

  useEffect(() => {
    if (!animating) return
    const total = animTotalSteps || nodes.length
    if (total === 0) {
      setAnimating(false)
      setVisibleSteps(null)
      return
    }
    const current = visibleSteps ?? 1
    if (current >= total) {
      const endTimer = setTimeout(() => {
        setAnimating(false)
        setVisibleSteps(null)
      }, 950)
      return () => clearTimeout(endTimer)
    }
    const timer = setTimeout(() => {
      setVisibleSteps(current + 1)
    }, 850)
    return () => clearTimeout(timer)
  }, [animating, visibleSteps, animTotalSteps, nodes.length])

  const startAnimation = useCallback(() => {
    if (nodes.length === 0 && !svgMarkup) return
    userAdjustedZoomRef.current = false
    setPan({ x: 0, y: 0 })
    setVisibleSteps(1)
    setAnimating(true)
  }, [nodes.length, svgMarkup])

  const openClassroomHref = useMemo(() => {
    const ch = artifact?.chapterTitle || payload.chapterTitle || 'Chapter Flowchart'
    const sub = artifact?.subject || payload.subject || 'Mathematics'
    const sp = new URLSearchParams({
      tool: 'chapter-flowcharts',
      artifactId: flowchartId,
      topic: ch,
      subject: sub,
    })
    return `/dashboard/${userId}/class/tool-chapter-flowcharts?${sp.toString()}`
  }, [artifact, payload, flowchartId, userId])

  if (!artifact) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-8">
          <h1 className="font-editorial text-2xl text-ink-primary">Flowchart not found</h1>
          <p className="text-sm text-ink-secondary">
            Generate a chapter flowchart first, then open it full screen from your saved cards.
          </p>
          <Link
            href={`/dashboard/${userId}/tool/chapter-flowcharts`}
            className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover"
          >
            Back to Chapter flowcharts
          </Link>
        </div>
      </main>
    )
  }

  const chapterTitle = artifact.chapterTitle || payload.chapterTitle || artifact.title
  const subject = artifact.subject || payload.subject || 'Subject'
  const complexity = payload.complexity || 'medium'
  const keyFormulas: string[] = Array.isArray(payload.keyFormulas) ? payload.keyFormulas : []
  const examTraps: string[] = Array.isArray(payload.examTraps) ? payload.examTraps : []

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#FAF8F5] text-ink-primary">
      {/* Top Full-Screen Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={`/dashboard/${userId}/tool/chapter-flowcharts`}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_back</span>
            <span>Flowcharts</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-editorial text-lg text-ink-primary">{chapterTitle}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {nodes.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (animating) {
                  setAnimating(false)
                  setVisibleSteps(null)
                } else {
                  startAnimation()
                }
              }}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-primary hover:bg-canvas-soft"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-base">
                {animating ? 'stop' : 'play_arrow'}
              </span>
              <span>{animating ? 'Show all' : 'Step-by-step'}</span>
            </button>
          )}

          <div className="flex items-center rounded-lg border border-border-subtle bg-canvas-soft p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                userAdjustedZoomRef.current = true
                setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))
              }}
              className="cursor-pointer rounded-md px-2.5 py-1.5 font-medium text-ink-primary hover:bg-surface"
              aria-label="Zoom out"
            >
              -
            </button>
            <span className="px-2 font-mono tabular-nums text-ink-secondary">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                userAdjustedZoomRef.current = true
                setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))
              }}
              className="cursor-pointer rounded-md px-2.5 py-1.5 font-medium text-ink-primary hover:bg-surface"
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => {
                userAdjustedZoomRef.current = false
                fitToViewport()
              }}
              className="cursor-pointer rounded-md px-2.5 py-1.5 font-medium text-ink-secondary hover:bg-surface hover:text-ink-primary"
            >
              Fit
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">dock_to_right</span>
            <span>{drawerOpen ? 'Hide notes' : 'Show notes'}</span>
          </button>

          <Link
            href={openClassroomHref}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-[#f4f9f6] hover:bg-accent-hover"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">cast_for_education</span>
            <span>Open in classroom</span>
          </Link>
        </div>
      </header>

      {/* Main Full-Screen Canvas + Side Notes */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          className={`relative flex-1 overflow-hidden bg-white select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {}
            setDragging(true)
            dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
          }}
          onPointerMove={(e) => {
            if (!dragging || !dragStartRef.current) return
            setPan({
              x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
              y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
            })
          }}
          onPointerUp={(e) => {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId)
            } catch {}
            setDragging(false)
            dragStartRef.current = null
          }}
          onPointerCancel={() => {
            setDragging(false)
            dragStartRef.current = null
          }}
        >
          <div
            className="flex h-full w-full items-center justify-center p-8"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: dragging ? 'none' : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
              willChange: 'transform',
            }}
          >
            {renderError ? (
              <div className="max-w-md rounded-xl border border-border-subtle bg-canvas-soft p-5 text-sm text-ink-secondary">
                {renderError}
              </div>
            ) : svgMarkup ? (
              <div
                ref={svgContainerRef}
                className="mermaid-fullscreen-canvas [&>svg]:max-w-none"
                dangerouslySetInnerHTML={{ __html: svgMarkup }}
              />
            ) : (
              <p className="text-sm text-ink-muted">Rendering concept architecture...</p>
            )}
          </div>
          <p className="pointer-events-none absolute bottom-3 left-4 rounded-md border border-border-subtle bg-surface/90 px-2.5 py-1 text-[11px] text-ink-muted">
            Drag to pan · Scroll to zoom
          </p>
        </div>

        {drawerOpen && (
          <aside className="w-80 shrink-0 overflow-y-auto border-l border-border-subtle bg-surface p-5 space-y-5 hidden md:block">
            {payload.summary && (
              <section className="space-y-1.5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Chapter flow
                </h2>
                <p className="text-sm leading-relaxed text-ink-secondary">{payload.summary}</p>
              </section>
            )}

            {keyFormulas.length > 0 && (
              <section className="space-y-2 border-t border-border-subtle pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Key formulas &amp; rules
                </h2>
                <ul className="space-y-1.5 text-xs leading-relaxed text-ink-primary">
                  {keyFormulas.map((f, i) => (
                    <li key={i} className="rounded-lg border border-border-subtle bg-canvas-soft/60 px-3 py-2">
                      {f}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {examTraps.length > 0 && (
              <section className="space-y-2 border-t border-border-subtle pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Board traps to watch
                </h2>
                <ul className="space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                  {examTraps.map((t, i) => (
                    <li key={i}>• {t}</li>
                  ))}
                </ul>
              </section>
            )}

            {nodes.length > 0 && (
              <section className="space-y-2 border-t border-border-subtle pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Concept nodes ({nodes.length})
                </h2>
                <div className="space-y-2">
                  {nodes.map((n, i) => (
                    <div
                      key={n.id || i}
                      className="rounded-lg border border-border-subtle bg-canvas-soft/40 p-2.5 text-xs"
                    >
                      <p className="font-semibold text-ink-primary">{n.label}</p>
                      {n.detail && <p className="mt-0.5 text-ink-secondary">{n.detail}</p>}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
