'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  X,
  BookOpen,
  ExternalLink,
} from 'lucide-react'

export interface SideBookViewerProps {
  /** Relative same-origin proxy URL (e.g. /api/pdf-proxy?file=jemh101.pdf) or NCERT textbook URL */
  pdfUrl: string
  /** Auto-scrolled page requested by tutor or lesson progression (1-based) */
  targetPage?: number
  /** Total pages in current chapter PDF */
  totalPages?: number
  /** Optional chapter or book title for minimal top bar */
  chapterTitle?: string
  /** Invoked when student manually navigates pages */
  onPageChange?: (page: number) => void
  /** Invoked when student closes the docked textbook viewer */
  onClose?: () => void
  /** Optional custom CSS classes */
  className?: string
}

function normalizeToSameOriginPdfUrl(rawUrl: string): string {
  if (!rawUrl) return ''
  const base = rawUrl.split('#')[0].trim()
  if (!base) return ''
  if (base.startsWith('/api/pdf-proxy')) {
    return base
  }
  const cleanName = (base.split('?')[0].split('/').pop() || '')
    .replace(/\s*\(\d+\)/g, '')
    .trim()
    .toLowerCase()
  if (cleanName.endsWith('.pdf')) {
    return `/api/pdf-proxy?file=${encodeURIComponent(cleanName)}`
  }
  return base
}

function extractPdfFilename(proxyOrUrl: string): string {
  if (!proxyOrUrl) return ''
  try {
    const u = new URL(proxyOrUrl, 'http://localhost')
    const f = u.searchParams.get('file')
    if (f) return f.trim().toLowerCase()
  } catch {}
  const last = (proxyOrUrl.split('#')[0].split('?')[0].split('/').pop() || '').trim().toLowerCase()
  return last.endsWith('.pdf') ? last : ''
}

// Session LRU cache of CDN-fetched same-origin blob: URLs so zero Voroa bandwidth is used for CDN chapters
// and Chromium renders PDFs inline without cross-origin iframe "refused to connect" blocks.
const pdfBlobCache = new Map<string, string>()

function getCdnChapterPdfUrl(filename: string): string {
  const base = (
    process.env.NEXT_PUBLIC_PDF_CDN_BASE_URL ||
    `${(process.env.NEXT_PUBLIC_ASSET_CDN_URL || 'https://cdn.anaxly.in').replace(/\/+$/, '')}/chapters`
  ).replace(/\/+$/, '')
  return `${base}/${encodeURIComponent(filename)}`
}

export function SideBookViewer({
  pdfUrl,
  targetPage = 1,
  totalPages,
  chapterTitle,
  onPageChange,
  onClose,
  className = '',
}: SideBookViewerProps) {
  const [currentPage, setCurrentPage] = useState<number>(() => Math.max(1, targetPage || 1))
  const [inputVal, setInputVal] = useState<string>(() => String(Math.max(1, targetPage || 1)))
  const [resolvedIframeBase, setResolvedIframeBase] = useState<string>('')
  const [isResolvingPdf, setIsResolvingPdf] = useState<boolean>(false)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  const cleanPdfUrl = normalizeToSameOriginPdfUrl(pdfUrl)
  const pdfFilename = extractPdfFilename(cleanPdfUrl)

  useEffect(() => {
    if (!cleanPdfUrl) {
      setResolvedIframeBase('')
      setIsResolvingPdf(false)
      return
    }
    if (!pdfFilename) {
      setResolvedIframeBase(cleanPdfUrl)
      setIsResolvingPdf(false)
      return
    }

    const cachedBlob = pdfBlobCache.get(pdfFilename)
    if (cachedBlob) {
      setResolvedIframeBase(cachedBlob)
      setIsResolvingPdf(false)
      return
    }

    // In local dev without matching CORS origin or if CDN doesn't host this file, fall back cleanly to same-origin /api/pdf-proxy
    let cancelled = false
    const controller = new AbortController()
    setIsResolvingPdf(true)

    const resolvePdf = async () => {
      try {
        const cdnUrl = getCdnChapterPdfUrl(pdfFilename)
        const res = await fetch(cdnUrl, { mode: 'cors', signal: controller.signal })
        const ct = (res.headers.get('content-type') || '').toLowerCase()
        if (res.ok && !ct.includes('text/html')) {
          const buf = await res.blob()
          const pdfBlob = new Blob([buf], { type: 'application/pdf' })
          const blobUrl = URL.createObjectURL(pdfBlob)
          if (cancelled) {
            URL.revokeObjectURL(blobUrl)
            return
          }
          if (pdfBlobCache.size >= 4) {
            const oldestKey = pdfBlobCache.keys().next().value
            if (oldestKey) {
              const oldUrl = pdfBlobCache.get(oldestKey)
              pdfBlobCache.delete(oldestKey)
              if (oldUrl) URL.revokeObjectURL(oldUrl)
            }
          }
          pdfBlobCache.set(pdfFilename, blobUrl)
          setResolvedIframeBase(blobUrl)
          setIsResolvingPdf(false)
          return
        }
      } catch {
        // Expected on localhost CORS or offline R2 miss — cleanly use same-origin /api/pdf-proxy stream below
      }
      if (!cancelled) {
        setResolvedIframeBase(cleanPdfUrl)
        setIsResolvingPdf(false)
      }
    }

    void resolvePdf()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [cleanPdfUrl, pdfFilename])

  // Sync internal state ONLY when parent updates targetPage or PDF URL (never re-trigger on local manual page turns!)
  // Debounce rapid parent targetPage bursts by 120ms (while applying immediately on mount/PDF switch) so Chromium PDFium isn't remounted repeatedly.
  const hasMountedSyncRef = useRef<boolean>(false)
  const lastPdfUrlSyncRef = useRef<string | null>(null)
  useEffect(() => {
    if (typeof targetPage === 'number' && targetPage > 0) {
      const intPage = Math.round(targetPage)
      const clamped = Math.max(1, totalPages ? Math.min(intPage, totalPages) : intPage)
      const isInitialOrPdfSwitch = !hasMountedSyncRef.current || lastPdfUrlSyncRef.current !== cleanPdfUrl
      hasMountedSyncRef.current = true
      lastPdfUrlSyncRef.current = cleanPdfUrl
      const applySync = () => {
        setCurrentPage((prev) => (prev === clamped ? prev : clamped))
        setInputVal((prev) => (prev === String(clamped) ? prev : String(clamped)))
      }
      if (isInitialOrPdfSwitch) {
        applySync()
        return
      }
      const t = setTimeout(applySync, 120)
      return () => clearTimeout(t)
    }
  }, [targetPage, totalPages, cleanPdfUrl])

  const navigateToPage = useCallback(
    (page: number) => {
      const intPage = Math.round(page)
      const clamped = Math.max(1, totalPages ? Math.min(intPage, totalPages) : intPage)
      setCurrentPage(clamped)
      setInputVal(String(clamped))
      onPageChange?.(clamped)

      if (iframeRef.current && (resolvedIframeBase || cleanPdfUrl)) {
        const base = resolvedIframeBase || cleanPdfUrl
        const nextUrl = `${base}#page=${clamped}&view=FitH&toolbar=0&navpanes=0`
        iframeRef.current.src = nextUrl
      }
    },
    [resolvedIframeBase, cleanPdfUrl, totalPages, onPageChange]
  )

  const handlePrev = useCallback(() => {
    if (currentPage > 1) {
      navigateToPage(currentPage - 1)
    }
  }, [currentPage, navigateToPage])

  const handleNext = useCallback(() => {
    if (!totalPages || currentPage < totalPages) {
      navigateToPage(currentPage + 1)
    }
  }, [currentPage, totalPages, navigateToPage])

  const handleCommitPage = useCallback(() => {
    const parsed = parseInt(inputVal.trim(), 10)
    if (!isNaN(parsed) && parsed > 0) {
      navigateToPage(parsed)
    } else {
      setInputVal(String(currentPage))
    }
  }, [inputVal, currentPage, navigateToPage])

  if (!pdfUrl || !cleanPdfUrl) {
    return null
  }

  const directOpenUrl = `${
    resolvedIframeBase.startsWith('blob:') && pdfFilename
      ? getCdnChapterPdfUrl(pdfFilename)
      : cleanPdfUrl
  }#page=${currentPage}&view=FitH`
  const iframeBaseUrl = resolvedIframeBase || cleanPdfUrl

  return (
    <div
      className={`flex flex-col w-full h-full bg-[#FAF8F4] text-[#0F172A] select-none rounded-2xl overflow-hidden ${className}`}
      data-testid="side-book-viewer"
    >
      {/* Minimal Header: [ Title ]  [ < ] Page [ N ] / Total [ > ]  [ External ] [ Close ] */}
      <div className="h-11 px-3.5 bg-[#FFFFFF] border-b border-[#E2E6EA] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 pr-2">
          <BookOpen className="w-3.5 h-3.5 text-[#1F3852] shrink-0" />
          <span className="text-xs font-serif text-[#0F172A] tracking-wide font-semibold truncate max-w-[120px] sm:max-w-[180px]">
            {chapterTitle || 'Textbook'}
          </span>
        </div>

        <div className="flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentPage <= 1}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F4F1EA] text-[#334155] hover:text-[#0F172A] disabled:opacity-25 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <span className="text-[#64748B] text-xs font-mono select-none">Page</span>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur()
              }
            }}
            onBlur={handleCommitPage}
            className="w-10 h-6 px-1 text-center bg-[#FAF8F4] border border-[#CBD5E1] rounded-md text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#255D88]"
            aria-label="Current page number"
          />
          {typeof totalPages === 'number' && totalPages > 0 && (
            <span className="text-[#64748B] text-xs font-mono select-none">
              / {totalPages}
            </span>
          )}

          <button
            type="button"
            onClick={handleNext}
            disabled={Boolean(totalPages && currentPage >= totalPages)}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F4F1EA] text-[#334155] hover:text-[#0F172A] disabled:opacity-25 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
            title="Next page"
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={directOpenUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F4F1EA] text-[#64748B] hover:text-[#1F3852] transition-colors"
            title="Open PDF in full tab"
            aria-label="Open PDF in full tab"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-rose-50 text-[#64748B] hover:text-[#DC2626] cursor-pointer transition-colors"
            title="Close textbook"
            aria-label="Close textbook"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Direct Same-Origin Embedded PDF Viewport (blob: from CDN or /api/pdf-proxy stream, never cross-origin 302) */}
      <div className="flex-1 w-full h-full relative overflow-hidden bg-[#F1F5F9]">
        {isResolvingPdf ? (
          <div className="flex h-full w-full items-center justify-center gap-2.5 text-xs font-medium text-[#64748B]">
            <span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#1F3852] border-t-transparent" />
            <span>Loading textbook chapter...</span>
          </div>
        ) : (
          <iframe
            key={`${iframeBaseUrl}::p${currentPage}`}
            ref={iframeRef}
            src={`${iframeBaseUrl}#page=${currentPage}&view=FitH&toolbar=0&navpanes=0`}
            className="w-full h-full border-0"
            title={chapterTitle || 'Textbook Page'}
          />
        )}
      </div>
    </div>
  )
}
