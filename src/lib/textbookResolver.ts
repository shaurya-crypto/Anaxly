/**
 * Textbook Resolver & Real-Time Auto-Scroll Engine (NCERT STEM Platform)
 * ----------------------------------------------------------------------
 * Resolves pedagogical teaching concepts, exercise numbers, examples, and topics
 * to exact PDF pages, bounding coordinates, and scroll targets in real time.
 */

import {
  TextbookChapter,
  TextbookIndexItem,
  getChapter,
  getChapterByPdf,
  getAllChapters,
  searchIndex,
  normalizeSubject,
} from './textbookRegistry'

export interface TextbookResolveQuery {
  classLevel?: number | string
  subject?: string
  category?: string
  chapterNumber?: number | string
  chapterOrderIndex?: number
  chapterTitle?: string
  topic?: string
  conceptTitle?: string
  conceptName?: string
  capsuleTitle?: string
  sectionNumber?: string
  exampleNumber?: string | number
  exerciseNumber?: string
  questionNumber?: string | number
  pdfPath?: string
  notesSourceFilename?: string
}

export interface ResolvedTextbookTarget {
  chapter: TextbookChapter
  matchedItem: TextbookIndexItem
  pdfPath: string
  page: number
  bbox: [number, number, number, number]
  topPercent: number
  scrollTargetY: number
  scrollUrl: string
  matchType:
    | 'exact_section'
    | 'exact_example'
    | 'exact_exercise'
    | 'exact_question'
    | 'fuzzy_topic'
    | 'proportional'
    | 'chapter_first_page'
  confidence: number
  label: string
}

export interface ResolveBookForChapterParams {
  classLevel?: number | string
  category?: string
  subject?: string
  chapterTitle?: string
  chapterOrderIndex?: number
  notesSourceFilename?: string
}

export interface ResolvedBook {
  id: string
  classLevel: number
  subject: string
  chapterNumber: number
  title: string
  chapterTitle: string
  pdfUrl: string
  totalPages: number
  pageWidth: number
  pageHeight: number
  bookCode: string
}

export interface ResolveTargetPageForLessonParams {
  conceptIndex?: number
  totalConcepts?: number
  moduleIndex?: number
  totalModules?: number
  totalPages: number
  conceptName?: string
  capsuleTitle?: string
  chapterNumber?: number
  classLevel?: number | string
  subject?: string
  pdfPath?: string
  content?: string
  extractedPage?: number
  allowApproximatePage?: boolean
}

function normalizeStr(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Extracts the chapter number from a chapter title, order index, or filename.
 */
export function extractChapterNumber(input: string): number | null {
  if (!input) return null
  const chMatch = input.match(/chapter\s*(\d+)/i) || input.match(/\bch\.?\s*(\d+)/i)
  if (chMatch) return parseInt(chMatch[1], 10)

  const fnMatch = input.match(/([a-z]+)(\d)(\d\d)/i)
  if (fnMatch) {
    const pt = parseInt(fnMatch[2], 10)
    const chInPt = parseInt(fnMatch[3], 10)
    if (pt === 2) {
      const code = fnMatch[1].toLowerCase()
      if (code === 'keph') return 7 + chInPt
      if (code === 'kech') return 6 + chInPt
      if (code === 'lemh') return 6 + chInPt
      if (code === 'leph') return 8 + chInPt
      if (code === 'lech') return 5 + chInPt
      if (code === 'iemh') return 8 + chInPt
      if (code === 'leec') return 8 + chInPt // Class 11 Eco Part B: Microeconomics (after Stats 1..8)
      if (code === 'keac') return 7 + chInPt
      if (code === 'leac') return 5 + chInPt
    }
    if (pt === 1 && fnMatch[1].toLowerCase() === 'keec') return 6 + chInPt // Class 12 Eco Part B: IED (after Macro 1..6)
    return chInPt
  }

  const numMatch = input.match(/\b(\d+)\b/)
  return numMatch ? parseInt(numMatch[1], 10) : null
}

/**
 * Extracts a clean lowercase chapter PDF filename (e.g. 'jemh101.pdf') from any path, URL, or code.
 */
export function extractTextbookFilename(pathOrUrl: string): string {
  if (!pathOrUrl) return ''
  let clean = pathOrUrl.split('#')[0].split('?')[0].trim()
  if (pathOrUrl.includes('file=')) {
    try {
      const u = new URL(pathOrUrl, 'http://localhost')
      const f = u.searchParams.get('file')
      if (f) clean = f
    } catch {}
  }
  const base = (clean.replace(/\\/g, '/').split('/').pop() || '').replace(/\s*\(\d+\)/g, '').trim().toLowerCase()
  if (!base) return ''
  return base.endsWith('.pdf') ? base : `${base}.pdf`
}

/**
 * Resolves any textbook path, filename, or URL into the same-origin /api/pdf-proxy endpoint
 * backed by local public/ PDFs, Supabase Storage `textbooks`, and upstream NCERT fallback.
 */
export function toProxyPdfUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return ''
  const filename = extractTextbookFilename(pathOrUrl)
  if (filename) {
    return `/api/pdf-proxy?file=${encodeURIComponent(filename)}`
  }
  return pathOrUrl
}

/**
 * Resolves any textbook path, filename, or code to the same-origin embedded PDF proxy URL.
 */
export function resolveLocalPdfUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return ''
  return toProxyPdfUrl(pathOrUrl)
}

/**
 * Converts any local textbook path, code, or filename into the official NCERT online PDF URL.
 * e.g. '/9/class9_maths/pt1/iemh101.pdf' -> 'https://ncert.nic.in/textbook/pdf/iemh101.pdf'
 * e.g. 'keph101 (1).pdf' -> 'https://ncert.nic.in/textbook/pdf/keph101.pdf'
 */
export function toNcertPdfUrl(pathOrFilename: string): string {
  if (!pathOrFilename) return ''
  if (pathOrFilename.startsWith('http://') || pathOrFilename.startsWith('https://')) {
    return pathOrFilename
  }
  const clean = pathOrFilename.replace(/\\/g, '/').split('/').pop() || ''
  let filename = clean.replace(/\s*\(\d+\)/, '').trim().toLowerCase()
  if (filename.length > 0) {
    if (!filename.endsWith('.pdf')) {
      filename += '.pdf'
    }
    return 'https://ncert.nic.in/textbook/pdf/' + filename
  }
  return pathOrFilename
}

/**
 * Constructs the canonical official NCERT textbook PDF URL for any class and subject.
 */
export function constructNcertPdfUrl(
  classLevel: number | string,
  subject: string,
  chapterNumber: number | string
): string {
  const normClass = typeof classLevel === 'string' ? parseInt(classLevel.replace(/\D/g, ''), 10) : classLevel
  const ch = typeof chapterNumber === 'string' ? parseInt(chapterNumber.replace(/\D/g, ''), 10) : chapterNumber
  const sub = normalizeSubject(subject)

  const pad = (n: number) => (n < 10 ? '0' + n : '' + n)

  // Class 9
  if (normClass === 9) {
    if (sub === 'mathematics') {
      if (ch <= 8) return 'https://ncert.nic.in/textbook/pdf/iemh10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/iemh20' + (ch - 8) + '.pdf'
    }
    if (sub === 'science') {
      return 'https://ncert.nic.in/textbook/pdf/iesc1' + pad(ch) + '.pdf'
    }
  }

  // Class 10
  if (normClass === 10) {
    if (sub === 'mathematics') {
      return 'https://ncert.nic.in/textbook/pdf/jemh1' + pad(ch) + '.pdf'
    }
    if (sub === 'science') {
      return 'https://ncert.nic.in/textbook/pdf/jesc1' + pad(ch) + '.pdf'
    }
  }

  // Class 11
  if (normClass === 11) {
    if (sub === 'mathematics') {
      return 'https://ncert.nic.in/textbook/pdf/kemh1' + pad(ch) + '.pdf'
    }
    if (sub === 'physics') {
      if (ch <= 7) return 'https://ncert.nic.in/textbook/pdf/keph10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/keph20' + (ch - 7) + '.pdf'
    }
    if (sub === 'chemistry') {
      if (ch <= 6) return 'https://ncert.nic.in/textbook/pdf/kech10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/kech20' + (ch - 6) + '.pdf'
    }
    if (sub === 'biology' || sub === 'science') {
      return 'https://ncert.nic.in/textbook/pdf/kebo1' + pad(ch) + '.pdf'
    }
    if (sub === 'economics') {
      // Class 11 CBSE 2026-27: Ch 1-8 Statistics (kest101..108), Ch 9-13 Microeconomics (leec201..205)
      if (ch <= 8) return 'https://ncert.nic.in/textbook/pdf/kest1' + pad(ch) + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/leec2' + pad(ch - 8) + '.pdf'
    }
    if (sub === 'accountancy') {
      if (ch <= 7) return 'https://ncert.nic.in/textbook/pdf/keac1' + pad(ch) + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/keac2' + pad(ch - 7) + '.pdf'
    }
    if (sub === 'business studies') {
      return 'https://ncert.nic.in/textbook/pdf/kebs1' + pad(ch) + '.pdf'
    }
  }

  // Class 12
  if (normClass === 12) {
    if (sub === 'mathematics') {
      if (ch <= 6) return 'https://ncert.nic.in/textbook/pdf/lemh10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/lemh20' + (ch - 6) + '.pdf'
    }
    if (sub === 'physics') {
      if (ch <= 8) return 'https://ncert.nic.in/textbook/pdf/leph10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/leph20' + (ch - 8) + '.pdf'
    }
    if (sub === 'chemistry') {
      if (ch <= 5) return 'https://ncert.nic.in/textbook/pdf/lech10' + ch + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/lech20' + (ch - 5) + '.pdf'
    }
    if (sub === 'biology' || sub === 'science') {
      return 'https://ncert.nic.in/textbook/pdf/lebo1' + pad(ch) + '.pdf'
    }
    if (sub === 'economics') {
      // Class 12 CBSE 2026-27: Ch 1-6 Macroeconomics (leec101..106), Ch 7-14 Indian Economic Development (keec101..108)
      if (ch <= 6) return 'https://ncert.nic.in/textbook/pdf/leec1' + pad(ch) + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/keec1' + pad(ch - 6) + '.pdf'
    }
    if (sub === 'accountancy') {
      if (ch <= 5) return 'https://ncert.nic.in/textbook/pdf/leac1' + pad(ch) + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/leac2' + pad(ch - 5) + '.pdf'
    }
    if (sub === 'business studies') {
      if (ch <= 8) return 'https://ncert.nic.in/textbook/pdf/lebs1' + pad(ch) + '.pdf'
      return 'https://ncert.nic.in/textbook/pdf/lebs2' + pad(ch - 8) + '.pdf'
    }
  }

  return 'https://ncert.nic.in/textbook/pdf/jemh1' + pad(ch) + '.pdf'
}

export function resolveBookForChapter(params: ResolveBookForChapterParams): ResolvedBook | null {
  const { classLevel, category, subject, chapterTitle, chapterOrderIndex, notesSourceFilename } = params
  const targetSub = subject || category || ''

  // 1. Try resolving by notesSourceFilename
  if (notesSourceFilename) {
    const ch = getChapterByPdf(notesSourceFilename)
    if (ch) {
      return {
        id: ch.id,
        classLevel: ch.classLevel,
        subject: ch.subject,
        chapterNumber: ch.chapterNumber,
        title: ch.chapterTitle,
        chapterTitle: ch.chapterTitle,
        pdfUrl: resolveLocalPdfUrl(ch.pdfPath),
        totalPages: ch.totalPages,
        pageWidth: ch.pageWidth,
        pageHeight: ch.pageHeight,
        bookCode: ch.bookCode,
      }
    }
  }

  // 2. Try resolving by classLevel + subject + chapterOrderIndex
  const chNum = chapterOrderIndex ?? (chapterTitle ? extractChapterNumber(chapterTitle) : undefined)
  if (classLevel && targetSub && chNum) {
    const ch = getChapter(classLevel, targetSub, chNum)
    if (ch) {
      return {
        id: ch.id,
        classLevel: ch.classLevel,
        subject: ch.subject,
        chapterNumber: ch.chapterNumber,
        title: ch.chapterTitle,
        chapterTitle: ch.chapterTitle,
        pdfUrl: resolveLocalPdfUrl(ch.pdfPath),
        totalPages: ch.totalPages,
        pageWidth: ch.pageWidth,
        pageHeight: ch.pageHeight,
        bookCode: ch.bookCode,
      }
    }
  }

  // 3. Try resolving by chapterTitle fuzzy search
  if (chapterTitle) {
    const normSearch = normalizeStr(chapterTitle)
    const normCls = classLevel ? parseInt(String(classLevel).replace(/\D/g, ''), 10) : undefined
    const normSub = targetSub ? normalizeSubject(targetSub) : undefined

    const match = getAllChapters().find((c) => {
      if (normCls && c.classLevel !== normCls) return false
      if (normSub && normalizeSubject(c.subject) !== normSub) return false
      const cTitle = normalizeStr(c.chapterTitle)
      return cTitle.includes(normSearch) || normSearch.includes(cTitle)
    })

    if (match) {
      return {
        id: match.id,
        classLevel: match.classLevel,
        subject: match.subject,
        chapterNumber: match.chapterNumber,
        title: match.chapterTitle,
        chapterTitle: match.chapterTitle,
        pdfUrl: resolveLocalPdfUrl(match.pdfPath),
        totalPages: match.totalPages,
        pageWidth: match.pageWidth,
        pageHeight: match.pageHeight,
        bookCode: match.bookCode,
      }
    }
  }

  // 4. Fallback: construct authentic NCERT code and serve via same-origin /api/pdf-proxy
  if (classLevel && targetSub && chNum) {
    const ncertUrl = constructNcertPdfUrl(classLevel, targetSub, chNum)
    return {
      id: `cbse-class${classLevel}-${normalizeSubject(targetSub)}-ch${chNum}`,
      classLevel: typeof classLevel === 'number' ? classLevel : parseInt(String(classLevel).replace(/\D/g, ''), 10) || 10,
      subject: targetSub,
      chapterNumber: chNum,
      title: chapterTitle || `Chapter ${chNum}`,
      chapterTitle: chapterTitle || `Chapter ${chNum}`,
      pdfUrl: resolveLocalPdfUrl(ncertUrl),
      totalPages: 30,
      pageWidth: 595,
      pageHeight: 842,
      bookCode: ncertUrl.split('/').pop()?.slice(0, 4) || '',
    }
  }

  return null
}

/**
 * Resolves a teacher's lesson topic or question into exact PDF page coordinates.
 */
export function resolveTextbookTarget(query: TextbookResolveQuery): ResolvedTextbookTarget | null {
  let chapter: TextbookChapter | undefined

  if (query.pdfPath || query.notesSourceFilename) {
    chapter = getChapterByPdf(query.pdfPath || query.notesSourceFilename || '')
  }

  const sub = query.subject || query.category
  const chNum = query.chapterNumber ?? query.chapterOrderIndex ?? (query.chapterTitle ? extractChapterNumber(query.chapterTitle) : undefined)

  if (!chapter && query.classLevel && sub && chNum) {
    chapter = getChapter(query.classLevel, sub, chNum)
  }

  if (!chapter && query.chapterTitle) {
    const normTitle = normalizeStr(query.chapterTitle)
    chapter = getAllChapters().find((c) => {
      const cTitle = normalizeStr(c.chapterTitle)
      return cTitle.includes(normTitle) || normTitle.includes(cTitle)
    })
  }

  if (!chapter) return null

  // 1. Exact Exercise Match
  if (query.exerciseNumber) {
    const exNumNorm = String(query.exerciseNumber).trim().toLowerCase().replace(/^exercise\s*/i, '')
    const exReg = new RegExp(`\\b(?:exercise|ex\\.?)\\s*${exNumNorm.replace('.', '\\.')}\\b`, 'i')
    const matchedEx =
      (exNumNorm === 'end'
        ? chapter.exercises.find((ex) => ex.number.toLowerCase() === 'end' && /exercise/i.test(ex.title || '')) ||
          chapter.exercises.find((ex) => ex.number.toLowerCase() === 'end')
        : undefined) ||
      chapter.exercises.find((ex) => {
        const eNum = ex.number.toLowerCase()
        return (
          eNum === exNumNorm ||
          eNum.endsWith(`.${exNumNorm}`) ||
          eNum === `${chapter.chapterNumber}.${exNumNorm}` ||
          exReg.test(ex.title)
        )
      })

    if (matchedEx) {
      if (query.questionNumber) {
        const qNumStr = String(query.questionNumber).trim().replace(/^(?:question|q\.?|problem)\s*/i, '')
        const qReg = new RegExp(`\\b(?:question|q\\.?|problem)?\\s*${qNumStr}\\b`, 'i')
        const matchedQ = matchedEx.questions.find(
          (q) => q.number === qNumStr || q.number.endsWith(`.${qNumStr}`) || qReg.test(q.title)
        )
        if (matchedQ) {
          return createResolvedTarget(chapter, matchedQ, 'exact_question', 1.0, `Exercise ${matchedEx.number} Q${matchedQ.number}`)
        }
      }
      return createResolvedTarget(chapter, matchedEx, 'exact_exercise', 0.98, matchedEx.title)
    }
  }

  // 2. Exact Example Match
  if (query.exampleNumber) {
    const exNumStr = String(query.exampleNumber).trim().replace(/^(?:example|eg\.?)\s*/i, '')
    const egReg = new RegExp(`\\b(?:example|eg\\.?)\\s*${exNumStr.replace('.', '\\.')}\\b`, 'i')
    const matchedEx = chapter.examples.find(
      (ex) =>
        ex.number === exNumStr ||
        ex.number.endsWith(`.${exNumStr}`) ||
        ex.number === `${chapter.chapterNumber}.${exNumStr}` ||
        egReg.test(ex.title)
    )
    if (matchedEx) {
      return createResolvedTarget(chapter, matchedEx, 'exact_example', 0.99, `Example ${matchedEx.number}`)
    }
  }

  // 3. Exact Section Number Match
  if (query.sectionNumber) {
    const sNum = String(query.sectionNumber).trim().replace(/^(?:section|sec\.?)\s*/i, '')
    const matchedSec = chapter.sections.find(
      (s) =>
        s.number === sNum ||
        s.number.endsWith(`.${sNum}`) ||
        s.number === `${chapter.chapterNumber}.${sNum}`
    )
    if (matchedSec) {
      return createResolvedTarget(chapter, matchedSec, 'exact_section', 0.99, `${matchedSec.number} ${matchedSec.title}`)
    }
  }

  // 4. Topic / Concept Title Matching
  const topicQuery = query.conceptName || query.conceptTitle || query.topic || query.capsuleTitle
  if (topicQuery) {
    // Prefer heading before colon (e.g. "Origin Distance: Finding distance from (0,0)" -> "Origin Distance")
    const headingPart = topicQuery.includes(':') ? topicQuery.split(':')[0].trim() : topicQuery
    const normHeading = normalizeStr(headingPart)
    const normTopic = normalizeStr(topicQuery)
    const topicTokens = (normHeading || normTopic).split(' ').filter((t) => t.length > 2)

    let bestItem: TextbookIndexItem | null = null
    let bestScore = 0

    // Check sections
    for (const sec of chapter.sections) {
      const normSecTitle = normalizeStr(sec.title)
      const normSec = normalizeStr(`${sec.number} ${sec.title}`)
      let score = 0
      if (normHeading && (normSecTitle === normHeading || normSec === normHeading)) {
        score = 0.99
      } else if (normHeading && (normSecTitle.includes(normHeading) || normHeading.includes(normSecTitle))) {
        score = 0.96
      } else if (normSec === normTopic || normSec.includes(normTopic) || normTopic.includes(normSec)) {
        score = 0.92
      } else if (topicTokens.length > 0) {
        const matches = topicTokens.filter((tok) => normSec.includes(tok)).length
        score = (matches / topicTokens.length) * 0.8
      }
      if (score > bestScore) {
        bestScore = score
        bestItem = sec
      }
    }

    // Check examples
    for (const ex of chapter.examples) {
      const normEx = normalizeStr(ex.title)
      let score = 0
      if (normEx.includes(normTopic)) {
        score = 0.9
      } else if (topicTokens.length > 0) {
        const matches = topicTokens.filter((tok) => normEx.includes(tok)).length
        score = (matches / topicTokens.length) * 0.75
      }
      if (score > bestScore) {
        bestScore = score
        bestItem = ex
      }
    }

    // Check exercises & questions
    for (const exer of chapter.exercises) {
      const normExer = normalizeStr(exer.title)
      if (normExer.includes(normTopic)) {
        const score = 0.9
        if (score > bestScore) {
          bestScore = score
          bestItem = exer
        }
      }
      for (const q of exer.questions) {
        const normQ = normalizeStr(q.title)
        if (normQ.includes(normTopic)) {
          const score = 0.88
          if (score > bestScore) {
            bestScore = score
            bestItem = q
          }
        }
      }
    }

    if (bestItem && bestScore >= 0.4) {
      return createResolvedTarget(chapter, bestItem, 'fuzzy_topic', bestScore, bestItem.title)
    }

    // Fall back to searchIndex across chapter
    const searchHits = searchIndex(topicQuery, {
      classLevel: chapter.classLevel,
      subject: chapter.subject,
      chapterNumber: chapter.chapterNumber,
    })
    if (searchHits.length > 0 && searchHits[0].relevance >= 0.6) {
      return createResolvedTarget(chapter, searchHits[0].item, 'fuzzy_topic', searchHits[0].relevance, searchHits[0].item.title)
    }
  }

  // Fallback: Chapter Page 1
  const firstItem: TextbookIndexItem = chapter.sections[0] || {
    id: 'ch-start',
    number: '1',
    title: chapter.chapterTitle,
    page: 1,
    bbox: [0, 0, chapter.pageWidth, 50],
    topPercent: 0.0,
  }

  return createResolvedTarget(chapter, firstItem, 'chapter_first_page', 0.5, chapter.chapterTitle)
}

function createResolvedTarget(
  chapter: TextbookChapter,
  item: TextbookIndexItem,
  matchType: ResolvedTextbookTarget['matchType'],
  confidence: number,
  label: string
): ResolvedTextbookTarget {
  const topY = item.bbox ? item.bbox[1] : 0
  const topPercent = item.topPercent ?? (topY / (chapter.pageHeight || 720))
  const scrollTargetY = Math.round(topY)

  const scrollUrl = `${chapter.pdfPath}#page=${item.page}&view=FitH,${scrollTargetY}`

  return {
    chapter,
    matchedItem: item,
    pdfPath: chapter.pdfPath,
    page: item.page,
    bbox: item.bbox,
    topPercent,
    scrollTargetY,
    scrollUrl,
    matchType,
    confidence,
    label,
  }
}

/**
 * Automatically computes the target PDF page for a lesson concept.
 * Combines explicit page instructions, figure manifest extracted pages,
 * exact exercise/example/section lookup, topic search, and proportional interpolation fallback.
 */
export function resolveTargetPageForLesson(params: ResolveTargetPageForLessonParams): number {
  const {
    content,
    extractedPage,
    conceptIndex = 0,
    totalConcepts = 1,
    moduleIndex = 0,
    totalModules = 1,
    totalPages,
    conceptName,
    capsuleTitle,
    chapterNumber,
    classLevel,
    subject,
    pdfPath,
    allowApproximatePage = true,
  } = params

  const effectiveTotalPages = Math.max(1, totalPages || 20)

  // 1. Explicit tutor directive: "Page 12", "page 5", "pg. 8"
  // Ignore printed book page numbers larger than the chapter PDF page count instead of clamping to the final page.
  if (content) {
    const pageMatch = content.match(/\b(?:page|pg\.?|p\.)\s*(\d+)\b/i)
    if (pageMatch) {
      const parsed = parseInt(pageMatch[1], 10)
      if (!isNaN(parsed) && parsed >= 1 && parsed <= effectiveTotalPages) {
        return parsed
      }
    }
  }

  // 2. Direct extracted figure page from manifest
  if (typeof extractedPage === 'number' && extractedPage > 0) {
    return Math.max(1, Math.min(effectiveTotalPages, extractedPage))
  }

  // 3. Extracted diagram / figure reference in content or filename (e.g. "fig_10_2" or "Fig. 10.2")
  if (content) {
    const figMatch = content.match(/fig(?:ure)?[_\s\.]*(\d+)[_\s\.]+(\d+)/i)
    if (figMatch) {
      const secNum = `${figMatch[1]}.${figMatch[2]}`
      const matched = resolveTextbookTarget({
        classLevel,
        subject,
        chapterNumber,
        pdfPath,
        sectionNumber: secNum,
      })
      if (matched && matched.matchType !== 'chapter_first_page' && matched.page) {
        return Math.max(1, Math.min(effectiveTotalPages, matched.page))
      }
    }
  }

  // 4. Scan content, conceptName, and capsuleTitle for Exercise, Example, Section, or Theorem patterns
  const scanText = [content, conceptName, capsuleTitle].filter(Boolean).join(' ')
  if (scanText) {
    // Check End-of-Chapter / Back Exercises before numbered Exercise Sets (unless an explicit X.Y exercise is named in content/concept)
    const numberedExMatch = scanText.match(/\b(?:exercises?(?:\s*set)?|ex\.?)\s*(\d+(?:\.\d+)?)\b/i)
    const isEndOfChapterMatch = /\b(?:end[-\s]+of[-\s]+chapter\s+exercises?|back\s+exercises?|chapter[-\s]+end\s+exercises?)\b/i.test(scanText)
    const explicitExMatchInContentOrConcept = [content, conceptName]
      .filter(Boolean)
      .join(' ')
      .match(/\b(?:exercises?(?:\s*set)?|ex\.?)\s*(\d+(?:\.\d+)?)\b/i)
    const qMatch = scanText.match(/\b(?:questions?|q\.?|problems?)\s*(?:(\d+)|(?:\d*\s*\(([ivxlcdm]+|[a-z]|\d+)\)))/i)
    const subPartMatch = scanText.match(/\b(?:questions?|q\.?|problems?)\s*\d*\s*\(([ivxlcdm]+|[a-z]|\d+)\)/i)
    const isExerciseQuestionContext = Boolean(
      (capsuleTitle && /\b(?:exercise\s*solver|ncert\s*exercise|\bexercises?\s+\d+\.\d+|end[-\s]+of[-\s]+chapter)\b/i.test(capsuleTitle)) ||
      subPartMatch ||
      qMatch
    )
    if (isEndOfChapterMatch && !explicitExMatchInContentOrConcept) {
      const endMatched = resolveTextbookTarget({
        classLevel,
        subject,
        chapterNumber,
        pdfPath,
        exerciseNumber: 'End',
        questionNumber: qMatch?.[1] ? qMatch[1] : undefined,
      })
      if (endMatched && endMatched.matchType !== 'chapter_first_page' && endMatched.page) {
        return Math.max(1, Math.min(effectiveTotalPages, endMatched.page))
      }
    }
    const exMatch = explicitExMatchInContentOrConcept || numberedExMatch
    if (exMatch) {
      const matched = resolveTextbookTarget({
        classLevel,
        subject,
        chapterNumber,
        pdfPath,
        exerciseNumber: exMatch[1],
        questionNumber: qMatch?.[1] ? qMatch[1] : undefined,
      })
      if (matched && matched.matchType !== 'chapter_first_page' && matched.page) {
        const inlineQuestions = (matched.matchedItem as { questions?: unknown[] } | undefined)?.questions
        const hasNoInlineQuestions = Array.isArray(inlineQuestions) && inlineQuestions.length === 0
        // When an Exercise Set heading sits near the bottom of page P and its sub-questions sit on P+1,
        // open P+1 when solving or asking specific sub-questions while preserving header lookup on P.
        const resolvedPage =
          matched.matchType === 'exact_exercise' &&
          isExerciseQuestionContext &&
          (hasNoInlineQuestions || (matched.topPercent ?? 0) >= 0.72) &&
          matched.page < effectiveTotalPages
            ? matched.page + 1
            : matched.page
        return Math.max(1, Math.min(effectiveTotalPages, resolvedPage))
      }
    }

    // Check Example
    const egMatch = scanText.match(/\b(?:example|eg\.?)\s*(\d+(?:\.\d+)?)/i)
    if (egMatch) {
      const matched = resolveTextbookTarget({
        classLevel,
        subject,
        chapterNumber,
        pdfPath,
        exampleNumber: egMatch[1],
      })
      if (matched && matched.matchType !== 'chapter_first_page' && matched.page) {
        return Math.max(1, Math.min(effectiveTotalPages, matched.page))
      }
    }

    // Check Section
    const secMatch = scanText.match(/\b(?:section|sec\.?)\s*(\d+(?:\.\d+)?)/i)
    if (secMatch) {
      const matched = resolveTextbookTarget({
        classLevel,
        subject,
        chapterNumber,
        pdfPath,
        sectionNumber: secMatch[1],
      })
      if (matched && matched.matchType !== 'chapter_first_page' && matched.page) {
        return Math.max(1, Math.min(effectiveTotalPages, matched.page))
      }
    }
  }

  // 5. Try exact topic match from textbook index
  const topicCandidates: string[] = []
  if (conceptName) topicCandidates.push(conceptName)
  if (capsuleTitle) topicCandidates.push(capsuleTitle)
  if (content) {
    if (content.includes('|')) {
      const parts = content.split('|').map((p) => p.trim()).filter((p) => p.length > 2 && !p.includes('/') && !p.includes('.webp') && !p.includes('.png'))
      topicCandidates.push(...parts)
    } else {
      topicCandidates.push(content)
    }
  }

  for (const cand of topicCandidates) {
    const matched = resolveTextbookTarget({
      classLevel,
      subject,
      chapterNumber,
      conceptName: cand,
      pdfPath,
    })
    if (matched && matched.matchType !== 'chapter_first_page' && matched.confidence >= 0.4) {
      return Math.max(1, Math.min(effectiveTotalPages, matched.page))
    }
  }

  if (!allowApproximatePage) {
    return 0
  }

  // 6. Mathematical concept progression interpolation across modules:
  const effTotalModules = Math.max(1, totalModules)
  const effTotalConcepts = Math.max(1, totalConcepts)
  const pagesPerModule = effectiveTotalPages / effTotalModules

  const basePage = moduleIndex === 0 ? 1 : Math.round(moduleIndex * pagesPerModule)
  const conceptOffset =
    effTotalConcepts > 1
      ? (conceptIndex / (effTotalConcepts - 1)) * Math.max(0, pagesPerModule - 1)
      : 0
  const targetPage = Math.round(basePage + conceptOffset)

  return Math.max(1, Math.min(effectiveTotalPages, targetPage))
}

/**
 * Computes the auto-scroll target when the teacher moves to a concept or stage in class.
 */
export function getAutoScrollTargetForLesson(params: {
  capsuleTitle?: string
  conceptName?: string
  classLevel?: number | string
  subject?: string
  chapterNumber?: number | string
}): ResolvedTextbookTarget | null {
  const { capsuleTitle, conceptName, classLevel, subject, chapterNumber } = params

  if (conceptName) {
    const res = resolveTextbookTarget({
      classLevel,
      subject,
      chapterNumber,
      conceptTitle: conceptName,
    })
    if (res && res.confidence >= 0.5) return res
  }

  if (capsuleTitle) {
    const res = resolveTextbookTarget({
      classLevel,
      subject,
      chapterNumber,
      topic: capsuleTitle,
    })
    if (res) return res
  }

  return resolveTextbookTarget({
    classLevel,
    subject,
    chapterNumber,
  })
}
