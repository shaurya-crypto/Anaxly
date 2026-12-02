import fs from 'fs'
import path from 'path'
import { TextbookPageEntry, findBestTextbookPage } from './textbookPageSearch'

export type { TextbookPageEntry, FindBestTextbookPageResult } from './textbookPageSearch'
export { findBestTextbookPage, formatTextbookExcerptForPrompt } from './textbookPageSearch'

export interface TextbookPagesDocument {
  file: string
  totalPages: number
  pages: TextbookPageEntry[]
}

const g = globalThis as typeof globalThis & {
  __textbookPagesStoreCache?: Map<string, TextbookPagesDocument | null>
}
const pagesCache = (g.__textbookPagesStoreCache ||= new Map<string, TextbookPagesDocument | null>())

export function extractPdfStem(rawFileOrUrl: string): string | null {
  if (!rawFileOrUrl || typeof rawFileOrUrl !== 'string') return null
  let cleaned = rawFileOrUrl.split('#')[0].trim()
  if (!cleaned) return null

  // Handle /api/pdf-proxy?file=iemh101.pdf or ?url=...
  if (cleaned.includes('?')) {
    const qIdx = cleaned.indexOf('?')
    const qs = new URLSearchParams(cleaned.slice(qIdx + 1))
    const inner = qs.get('file') || qs.get('url')
    if (inner) cleaned = inner.split('#')[0].split('?')[0].trim()
    else cleaned = cleaned.slice(0, qIdx).trim()
  }

  const base = path.posix.basename(cleaned.replace(/\\/g, '/'))
  const normalized = base
    .replace(/\s*\(\d+\)/g, '')
    .replace(/\.(?:pdf|json)$/i, '')
    .trim()
    .toLowerCase()

  if (!normalized || normalized.includes('..') || !/^[a-z0-9][a-z0-9_-]{1,64}$/i.test(normalized)) {
    return null
  }
  return normalized
}

export function loadTextbookPagesDocument(rawFileOrUrl: string): TextbookPagesDocument | null {
  const stem = extractPdfStem(rawFileOrUrl)
  if (!stem) return null

  if (pagesCache.has(stem)) {
    return pagesCache.get(stem) || null
  }

  const jsonPath = path.join(process.cwd(), 'public', 'textbook-pages', `${stem}.json`)
  try {
    if (!fs.existsSync(jsonPath)) {
      pagesCache.set(stem, null)
      return null
    }
    const raw = fs.readFileSync(jsonPath, 'utf8')
    const parsed = JSON.parse(raw) as TextbookPagesDocument
    if (!parsed || !Array.isArray(parsed.pages)) {
      pagesCache.set(stem, null)
      return null
    }
    pagesCache.set(stem, parsed)
    return parsed
  } catch (err) {
    console.warn(`[TextbookPagesStore] Failed reading ${jsonPath}:`, err)
    pagesCache.set(stem, null)
    return null
  }
}

export function findBestTextbookPageFromStore(
  rawFileOrUrl: string,
  query: string,
  options?: { window?: number }
) {
  const doc = loadTextbookPagesDocument(rawFileOrUrl)
  if (!doc) return null
  return findBestTextbookPage(doc.pages, query, options)
}
