import fs from 'node:fs'
import path from 'node:path'
import { createAdminClient } from '@/utils/supabase/admin'
import {
  constructNcertPdfUrl,
  resolveBookForChapter,
} from '@/lib/textbookResolver'

export interface ChapterPdfCandidate {
  chapterKey: string
  classLevel: string
  subject: string
  chapterTitle: string
  filename: string
  localFilePath: string | null
  publicRelPath: string | null
  remoteFallbackUrl: string
}

let cachedPdfIndex: Map<string, string> | null = null

function getPublicPdfIndex(): Map<string, string> {
  if (cachedPdfIndex) return cachedPdfIndex
  const index = new Map<string, string>()
  const publicDir = path.join(process.cwd(), 'public')

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        // Skip unrelated static image folders for speed
        if (
          entry.name === 'tool-cards' ||
          entry.name === 'mock_papers'
        ) {
          continue
        }
        walk(fullPath)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
        index.set(entry.name.toLowerCase(), fullPath)
      }
    }
  }

  walk(publicDir)
  cachedPdfIndex = index
  return index
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function buildChapterKey(
  classLevel: string,
  subject: string,
  chapterTitle: string
): string {
  const clsNum = classLevel.replace(/\D/g, '') || '9'
  const sub = slugPart(subject || 'general')
  const ch = slugPart(chapterTitle || 'chapter').slice(0, 72)
  return `class_${clsNum}__${sub}__${ch}`
}

function extractFilenameFromUrl(url: string): string | null {
  if (!url) return null
  try {
    const qIdx = url.indexOf('file=')
    if (qIdx !== -1) {
      const raw = decodeURIComponent(url.slice(qIdx + 5).split('&')[0])
      const base = path.posix.basename(raw)
      if (base.toLowerCase().endsWith('.pdf')) return base
    }
    const clean = url.split('?')[0].split('#')[0]
    const base = path.posix.basename(clean)
    if (base.toLowerCase().endsWith('.pdf')) return base
  } catch {}
  return null
}

function extractChapterNumberFallback(chapterTitle: string): number {
  const m = chapterTitle.match(/(?:chapter|ch\.?|unit|part)\s*(\d+)/i) || chapterTitle.match(/^(\d+)\b/)
  return m ? Math.max(1, parseInt(m[1], 10)) : 1
}

export function findChapterPdfCandidate(params: {
  classLevel?: string | null
  subject?: string | null
  chapterTitle?: string | null
  chapterOrderIndex?: number | null
  notesSourceFilename?: string | null
}): ChapterPdfCandidate {
  const classLevel = params.classLevel?.trim() || 'Class 9'
  const subject = params.subject?.trim() || 'Mathematics'
  const chapterTitle = params.chapterTitle?.trim() || 'Chapter 1'
  const chapterNum = params.chapterOrderIndex ?? extractChapterNumberFallback(chapterTitle)

  const resolved = resolveBookForChapter({
    classLevel,
    subject,
    chapterTitle,
    chapterOrderIndex: chapterNum,
    notesSourceFilename: params.notesSourceFilename || undefined,
  })

  const explicitFilename = params.notesSourceFilename ? extractFilenameFromUrl(params.notesSourceFilename) : null
  const remoteFallbackUrl = explicitFilename
    ? `https://ncert.nic.in/textbook/pdf/${explicitFilename}`
    : constructNcertPdfUrl(classLevel, subject, chapterNum)
  const resolvedFilename = resolved ? extractFilenameFromUrl(resolved.pdfUrl) : null
  const remoteFilename = extractFilenameFromUrl(remoteFallbackUrl)
  const filename = explicitFilename || resolvedFilename || remoteFilename || 'iemh101.pdf'

  const pdfIndex = getPublicPdfIndex()
  const localFilePath =
    pdfIndex.get(filename.toLowerCase()) ||
    (remoteFilename ? pdfIndex.get(remoteFilename.toLowerCase()) || null : null)

  const publicDir = path.join(process.cwd(), 'public')
  const publicRelPath = localFilePath
    ? '/' + path.relative(publicDir, localFilePath).split(path.sep).join('/')
    : null

  return {
    chapterKey: buildChapterKey(classLevel, subject, chapterTitle),
    classLevel,
    subject,
    chapterTitle,
    filename,
    localFilePath,
    publicRelPath,
    remoteFallbackUrl,
  }
}

export async function loadChapterPdfBuffer(
  candidate: ChapterPdfCandidate
): Promise<Buffer | null> {
  // 1. Local disk under public/ (fastest in dev when local PDFs exist)
  if (candidate.localFilePath && fs.existsSync(candidate.localFilePath)) {
    try {
      return fs.readFileSync(candidate.localFilePath)
    } catch {}
  }

  // 2. Cloudflare R2 / configured PDF CDN (primary source on production Voroa where public/9..12 are offloaded)
  const pdfCdnBases = [
    process.env.PDF_CDN_BASE_URL,
    process.env.NEXT_PUBLIC_ASSET_CDN_URL ? `${process.env.NEXT_PUBLIC_ASSET_CDN_URL.replace(/\/+$/, '')}/pdfs` : '',
    process.env.NEXT_PUBLIC_ASSET_CDN_URL,
  ]
    .map((v) => String(v || '').trim().replace(/\/+$/, ''))
    .filter(Boolean)

  for (const base of Array.from(new Set(pdfCdnBases))) {
    const urlsToTry = [
      `${base}/${encodeURIComponent(candidate.filename)}`,
      ...(candidate.publicRelPath ? [`${base}${candidate.publicRelPath}`] : []),
    ]
    for (const cdnUrl of urlsToTry) {
      try {
        const res = await fetch(cdnUrl, { signal: AbortSignal.timeout(20000) })
        const ct = (res.headers.get('content-type') || '').toLowerCase()
        if (res.ok && !ct.includes('text/html')) {
          const ab = await res.arrayBuffer()
          if (ab.byteLength > 1024) {
            return Buffer.from(ab)
          }
        }
      } catch {}
    }
  }

  // 3. Supabase Storage textbooks bucket
  try {
    const admin = createAdminClient()
    const { data } = await admin.storage
      .from('textbooks')
      .download(`chapters/${candidate.filename}`)
    if (data) {
      const ab = await data.arrayBuffer()
      if (ab.byteLength > 1024) {
        return Buffer.from(ab)
      }
    }
  } catch {}

  // 3. Upstream NCERT PDF fallback
  if (candidate.remoteFallbackUrl) {
    try {
      const res = await fetch(candidate.remoteFallbackUrl, {
        signal: AbortSignal.timeout(20000),
      })
      if (res.ok) {
        const ab = await res.arrayBuffer()
        if (ab.byteLength > 1024) {
          return Buffer.from(ab)
        }
      }
    } catch {}
  }

  return null
}
