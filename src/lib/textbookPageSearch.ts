export interface TextbookPageEntry {
  page: number
  text: string
}

export interface FindBestTextbookPageResult {
  bestPage: number
  score: number
  excerptPages: TextbookPageEntry[]
  matchedReason: string
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'what', 'which',
  'where', 'when', 'how', 'are', 'is', 'was', 'were', 'will', 'can', 'does',
  'textbook', 'exercise', 'solver', 'module', 'chapter', 'concept', 'question',
  'problem', 'find', 'look', 'page', 'class', 'part',
])

function normalizeText(s: string): string {
  return (s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeQuery(query: string): string[] {
  return normalizeText(query)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
}

function looksLikeQuestionBodyTop(text: string): boolean {
  const head = (text || '').slice(0, 750)
  return (
    /(?:^|\n)\s*\((?:i|ii|iii|iv|v|1|2|a|b)\)\s+[A-Z0-9]/m.test(head) ||
    /(?:^|\n)\s*1\.\s+[A-Z]/m.test(head) ||
    /\bReferring to Fig\.\s*\d+\.\d+|\bUsing Fig\.\s*\d+\.\d+|\banswer the following questions/i.test(head) ||
    /^\s*Fig\.\s*\d+\.\d+/im.test(head)
  )
}

/**
 * Finds the best matching 1-based PDF page for a question, exercise, figure, or topic query
 * inside extracted textbook pages. Handles split-page NCERT Exercise layouts (where "Exercise Set 1.1"
 * appears near the bottom of page P and questions (i)-(iv) + Fig. appear at the top of page P+1).
 */
/**
 * Extract the printed textbook page number (e.g. "117" from "Work, Energy... 117" or ".indd 117")
 * and primary numbered section heading (e.g. "7.1 Work Done by a Constant Force") from page text.
 */
export function extractPrintedBookPageAndHeading(text: string): { bookPage?: number; heading?: string } {
  if (!text) return {}
  let bookPage: number | undefined
  const inddMatch = text.match(/Chapter-\d+\.indd\s+(\d{1,3})\b/i)
  if (inddMatch && inddMatch[1]) {
    bookPage = parseInt(inddMatch[1], 10)
  } else {
    const firstLine = (text.split(/\r?\n/)[0] || '').trim()
    const leadMatch = firstLine.match(/^(\d{1,3})\b/)
    const trailMatch = firstLine.match(/\b(\d{1,3})$/)
    const candidate = leadMatch?.[1] || (!/grade\s*\d+|class\s*\d+|chapter\s*\d+/i.test(firstLine) ? trailMatch?.[1] : undefined)
    if (candidate) {
      const n = parseInt(candidate, 10)
      if (n >= 1 && n <= 450) bookPage = n
    }
  }
  const headingMatch = text.match(/(?:^|\n)\s*(\d+\.\d+(?:\.\d+)?\s+[A-Z][^\n]{2,80})/)
  const heading = headingMatch?.[1]?.replace(/\s+/g, ' ').trim()
  return { bookPage, heading }
}

export function findBestTextbookPage(
  pages: TextbookPageEntry[],
  query: string,
  options?: { window?: number; conceptIndex?: number; totalConcepts?: number }
): FindBestTextbookPageResult | null {
  if (!Array.isArray(pages) || pages.length === 0) return null
  const rawQuery = (query || '').trim()
  if (!rawQuery) {
    return {
      bestPage: pages[0].page,
      score: 0,
      excerptPages: pages.slice(0, 2),
      matchedReason: 'first_page_default',
    }
  }

  const exMatch = rawQuery.match(/\b(?:end-of-chapter\s+exercises?|exercises?(?:\s*set)?|ex\.?|think\s+and\s+reflect)\s*(\d+(?:\.\d+)?)?/i)
  const qNumMatch = rawQuery.match(/\b(?:questions?|q\.?|problems?)\s*(\d+)/i)
  const subPartMatch = rawQuery.match(/\b(?:q\.?\s*\d*\s*)?\(([ivxlcdm]+|[a-z]|\d+)\)/i)
  const figMatch = rawQuery.match(/\bfig(?:ure)?\.?\s*(\d+\.\d+)\b/i)
  const egMatch = rawQuery.match(/\b(?:examples?|eg\.?)\s*(\d+(?:\.\d+)?)\b/i)
  const pageCiteMatch = rawQuery.match(/\b(?:page|pg\.?|p\.)\s*(\d+)\b/i)
  const isEndOfChapterQuery = /\bend[-\s]+of[-\s]+chapter(?:\s+exercises?)?|\bback\s+exercises?\b/i.test(rawQuery)
  const wantsSpecificQuestion = Boolean(qNumMatch || subPartMatch || figMatch || /solver|q\.|end[-\s]+of[-\s]+chapter/i.test(rawQuery))

  const tokens = tokenizeQuery(rawQuery)

  // Fast explicit page citation within bounds
  if (pageCiteMatch) {
    const cited = parseInt(pageCiteMatch[1], 10)
    if (!isNaN(cited) && cited >= 1 && cited <= pages.length && !exMatch && !figMatch && !egMatch) {
      const idx = pages.findIndex((p) => p.page === cited)
      if (idx >= 0) {
        const win = Math.max(0, Math.min(2, options?.window ?? 1))
        return {
          bestPage: cited,
          score: 100,
          excerptPages: pages.slice(Math.max(0, idx - win), Math.min(pages.length, idx + win + 1)),
          matchedReason: 'explicit_page_citation',
        }
      }
    }
  }

  let bestIdx = 0
  let bestScore = -1
  let bestReason = 'token_match'

  for (let i = 0; i < pages.length; i++) {
    const entry = pages[i]
    const text = entry.text || ''
    const lower = text.toLowerCase()
    const norm = normalizeText(text)
    let score = 0
    const reasons: string[] = []

    if (figMatch) {
      const figNum = figMatch[1]
      const figRe = new RegExp(`\\bfig(?:ure)?\\.?\\s*${figNum.replace('.', '\\.')}\\b`, 'i')
      if (figRe.test(text)) {
        score += 90
        reasons.push(`fig_${figNum}`)
      }
    }

    if (isEndOfChapterQuery) {
      if (/\bend[-\s]+of[-\s]+chapter\s+exercises?\b/i.test(text)) {
        score += 120
        reasons.push('end_of_chapter_exercises')
      } else if (/\bchapter\s+summary\b|\bexercises\b/i.test(text)) {
        score += 30
      }
    }

    if (exMatch && exMatch[1]) {
      const exNum = exMatch[1]
      const exHeadingRe = new RegExp(`\\b(?:exercise\\s*set|exercises?|ex\\.?)\\s*${exNum.replace('.', '\\.')}\\b`, 'i')
      const m = text.match(exHeadingRe)
      if (m && m.index !== undefined) {
        score += 75
        reasons.push(`exercise_${exNum}`)
        const relPos = m.index / Math.max(1, text.length)
        // If "Exercise Set X.Y" appears in the last 28% of page P and page P+1 starts with questions/figure,
        // score page P+1 higher when searching for a specific question or solver exercise.
        if (relPos >= 0.72 && i + 1 < pages.length && looksLikeQuestionBodyTop(pages[i + 1].text)) {
          score -= wantsSpecificQuestion ? 22 : 5
        }
      }
      // Also boost page P+1 directly when page P ended with this Exercise Set heading
      if (i > 0) {
        const prevText = pages[i - 1].text || ''
        const prevM = prevText.match(exHeadingRe)
        if (prevM && prevM.index !== undefined) {
          const prevRelPos = prevM.index / Math.max(1, prevText.length)
          if (prevRelPos >= 0.7 && looksLikeQuestionBodyTop(text)) {
            score += wantsSpecificQuestion ? 88 : 55
            reasons.push(`exercise_${exNum}_continuation`)
          }
        }
      }
    }

    if (egMatch) {
      const egNum = egMatch[1]
      const egRe = new RegExp(`\\bexample\\s*${egNum.replace('.', '\\.')}\\b`, 'i')
      if (egRe.test(text)) {
        score += 85
        reasons.push(`example_${egNum}`)
      }
    }

    if (subPartMatch) {
      const part = subPartMatch[1].toLowerCase()
      const partRe = new RegExp(`(?:^|\\n)\\s*\\(${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)\\s+`, 'im')
      if (partRe.test(text)) {
        score += 36
        reasons.push(`part_${part}`)
      }
    }

    if (qNumMatch) {
      const qn = qNumMatch[1]
      const qRe = new RegExp(`(?:^|\\n)\\s*(?:${qn}\\.|question\\s*${qn}\\b|q\\.?\\s*${qn}\\b)`, 'im')
      if (qRe.test(text)) {
        score += 28
        reasons.push(`q_${qn}`)
      }
    }

    if (tokens.length > 0) {
      let tokenHits = 0
      for (const tok of tokens) {
        if (norm.includes(tok) || lower.includes(tok)) tokenHits += 1
      }
      score += (tokenHits / tokens.length) * 45
      if (tokenHits > 0) reasons.push(`tokens_${tokenHits}/${tokens.length}`)

      // Section-heading boost: matching numbered chapter headings (e.g. "7.1 Work Done by a Constant Force")
      const headingMatches = Array.from(text.matchAll(/(?:^|\n)\s*\d+\.\d+(?:\.\d+)?\s+([^\n]{3,90})/g))
      const headingNorm = normalizeText(headingMatches.map((m) => m[1] || '').join(' '))
      if (headingNorm) {
        let headingHits = 0
        for (const tok of tokens) {
          if (headingNorm.includes(tok)) headingHits += 1
        }
        if (headingHits > 0) {
          score += (headingHits / tokens.length) * 34
          reasons.push(`heading_${headingHits}/${tokens.length}`)
        }
      }

      // Formula/unit cue boost when looking up mathematical formulation, SI units, or laws
      if (/\b(?:formulation|formula|unit|si|equation|law|definition|theorem)\b/i.test(query)) {
        if (/\b(?:SI\s+unit|joule|newton|1\s*J\s*=|W\s*=\s*F|defined\s+as|Eq\.\s*\(\d+\.\d+\))/i.test(text)) {
          score += 14
          reasons.push('formula_cue')
        }
      }

      // Concept-lookup filter: avoid jumping into end-of-chapter Exercises / Pause and Ponder / Summary
      // unless the query explicitly asks for exercises, examples, pause/ponder, or questions.
      const isAskingForPracticeOrEnd = /\b(?:exercise|question|ex\.?|example|pause|ponder|summary|learnt|q\.?\d)\b/i.test(query)
      if (!isAskingForPracticeOrEnd) {
        const hasEndOrPonder = /\b(?:Pause\s+and\s+Ponder|EXERCISES|What\s+you\s+have\s+learnt|In\s+a\s+nutshell)\b/i.test(text)
        const hasMatchingSectionHeading = Boolean(headingNorm && tokens.some((tok) => headingNorm.includes(tok)))
        if (hasEndOrPonder && !hasMatchingSectionHeading) {
          score -= 28
          reasons.push('end_section_penalty')
        }
      }
    }

    if (score > bestScore) {
      bestScore = score
      bestIdx = i
      bestReason = reasons.join('+') || 'fallback'
    }
  }

  const win = Math.max(0, Math.min(2, options?.window ?? 1))
  const start = Math.max(0, bestIdx - win)
  const end = Math.min(pages.length, bestIdx + win + 1)

  return {
    bestPage: pages[bestIdx].page,
    score: Math.round(bestScore * 100) / 100,
    excerptPages: pages.slice(start, end),
    matchedReason: bestReason,
  }
}

/**
 * Formats relevant verbatim textbook pages into a compact context string for the live tutor prompt.
 */
export function formatTextbookExcerptForPrompt(
  pages: TextbookPageEntry[],
  queries: string[],
  maxChars = 3200
): string {
  if (!Array.isArray(pages) || pages.length === 0) return ''

  const pickedPagesMap = new Map<number, TextbookPageEntry>()
  for (const q of queries) {
    if (!q || !q.trim()) continue
    const found = findBestTextbookPage(pages, q, { window: 1 })
    if (found) {
      // Prioritize exact bestPage + previous page (where Exercise header may sit) + next page
      const sorted = [...found.excerptPages].sort((a, b) => {
        if (a.page === found.bestPage) return -1
        if (b.page === found.bestPage) return 1
        return a.page - b.page
      })
      for (const p of sorted) {
        if (!pickedPagesMap.has(p.page)) {
          pickedPagesMap.set(p.page, p)
        }
      }
    }
  }

  if (pickedPagesMap.size === 0) {
    for (const p of pages.slice(0, 2)) {
      pickedPagesMap.set(p.page, p)
    }
  }

  const ordered = Array.from(pickedPagesMap.values()).sort((a, b) => a.page - b.page)
  const blocks: string[] = []
  let used = 0

  for (const entry of ordered) {
    const header = `--- Textbook PDF Page ${entry.page} ---\n`
    const remaining = maxChars - used - header.length
    if (remaining <= 160) break
    const body = entry.text.length > remaining ? `${entry.text.slice(0, remaining - 3).trim()}...` : entry.text
    const block = `${header}${body}`
    blocks.push(block)
    used += block.length + 2
  }

  return blocks.join('\n\n')
}

/**
 * Builds the hybrid verbatim textbook block for the Gemini Live systemInstruction:
 * - For chapters <= maxFullChapterChars (~16k tokens, covering ~90% of all NCERT PDFs),
 *   returns 100% of every page in the chapter verbatim with explicit PDF page numbers.
 * - For very large chapters (> maxFullChapterChars), returns an active page window +/-3 pages
 *   plus query hits and ALL Exercise / In-Text Question / Summary pages in the chapter.
 */
export function buildHybridChapterBookBlock(
  pages: TextbookPageEntry[],
  options?: {
    activePage?: number
    queries?: string[]
    maxFullChapterChars?: number
  }
): string {
  if (!Array.isArray(pages) || pages.length === 0) return ''
  const maxFullChars = options?.maxFullChapterChars ?? 64000
  const formattedAll = pages
    .map((p) => `--- [NCERT PDF Page ${p.page}] ---\n${(p.text || '').trim()}`)
    .join('\n\n')

  if (formattedAll.length <= maxFullChars) {
    return `=== COMPLETE VERBATIM NCERT CHAPTER TEXT (PDF PAGES 1 TO ${pages.length}) ===\n${formattedAll}`
  }

  // Large chapter fallback: active page window + all exercise/question pages + query hits
  const picked = new Map<number, TextbookPageEntry>()
  const activePg = Math.max(1, Math.min(pages.length, options?.activePage || 1))
  for (const p of pages) {
    if (Math.abs(p.page - activePg) <= 3) {
      picked.set(p.page, p)
    } else if (
      /\b(?:end-of-chapter\s+exercises?|exercise(?:\s*set)?\s*\d+(?:\.\d+)?|in-text\s+questions|think\s+and\s+reflect|chapter\s+summary|exercises)\b/i.test(
        p.text || ''
      )
    ) {
      picked.set(p.page, p)
    }
  }
  for (const q of options?.queries || []) {
    if (!q || !q.trim()) continue
    const hit = findBestTextbookPage(pages, q, { window: 1 })
    if (hit) {
      for (const ep of hit.excerptPages) {
        picked.set(ep.page, ep)
      }
    }
  }

  const ordered = Array.from(picked.values()).sort((a, b) => a.page - b.page)
  const blocks: string[] = []
  let used = 0
  for (const p of ordered) {
    const chunk = `--- [NCERT PDF Page ${p.page}] ---\n${(p.text || '').trim()}`
    if (used + chunk.length > maxFullChars && blocks.length > 0) break
    blocks.push(chunk)
    used += chunk.length + 2
  }
  return `=== VERBATIM NCERT CHAPTER EXCERPTS (ACTIVE WINDOW + ALL EXERCISES; CALL open_book_page FOR ANY OTHER PAGE) ===\n${blocks.join('\n\n')}`
}

/**
 * Verifies whether a posed question or worked numerical genuinely exists in the loaded NCERT
 * textbook pages (using substantive word & numeric literal overlap). Returns { isTextbook: false }
 * for tutor-generated extra/practice questions so the UI labels them "Practice Question" instead
 * of inventing a fake "Exercise X.Y" prefix or jumping SideBookViewer.
 */
export function verifyQuestionAgainstBook(
  pages: TextbookPageEntry[],
  questionText: string
): { isTextbook: boolean; matchedPage?: number } {
  if (!Array.isArray(pages) || pages.length === 0 || !questionText || !questionText.trim()) {
    return { isTextbook: false }
  }
  // Strip any artificial header prefix before checking body against textbook
  const cleanedBody = questionText
    .replace(/^(?:textbook(?:\s*pg\.?\s*\d+)?\s*[•:\-\s]*)?(?:exercise(?:\s*set)?\s*\d+(?:\.\d+)?|end-of-chapter\s+exercises?|practice\s+(?:question|problem))(?:\s*[•,:\-\s]*q\.?\s*(?:\d+|\([a-z0-9ivx]+\))(?:\([a-z0-9ivx]+\))?)?\s*[•:\-—]*/i, '')
    .trim()
  const inspectText = cleanedBody.length >= 12 ? cleanedBody : questionText

  const normalizeWithSignedNums = (s: string) =>
    (s || '')
      .normalize('NFC')
      .replace(/[\u2013\u2014−-][\s\u2000-\u200A]*(?=\d)/g, '-')
      .toLowerCase()
      .replace(/[^a-z0-9\s.-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

  const normInspect = normalizeWithSignedNums(inspectText)
  const rawTokens = normInspect
    .replace(/\b(?:what|which|where|find|show|that|prove|calculate|determine|explain|following|equation|straight|line|point|points|passing|through|parallel|axis|reflection|coordinates|values)\b/g, ' ')
    .split(/\s+/)
    .filter((w) => (w.length >= 4 || /^[a-z]\d+$/i.test(w)) && !STOP_WORDS.has(w))
  const uniqueTokens = Array.from(new Set(rawTokens))

  const numMatches = Array.from(normInspect.matchAll(/(?<!\w)-?\d+(?:\.\d+)?/g)).map((m) => m[0])
  const significantNums = Array.from(new Set(numMatches)).filter(
    (n) => !/^0$|^1$/.test(n) || numMatches.length >= 2
  )

  let bestScore = 0
  let bestPage: number | undefined

  for (const p of pages) {
    const normPage = normalizeWithSignedNums(p.text || '')
    let tokenHits = 0
    for (const tok of uniqueTokens) {
      if (normPage.includes(tok)) tokenHits++
    }
    let numHits = 0
    for (const num of significantNums) {
      const escaped = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (new RegExp(`(?<!\\d)${escaped}(?!\\d)`).test(normPage)) {
        numHits++
      }
    }

    const tokenRatio = uniqueTokens.length > 0 ? tokenHits / uniqueTokens.length : 0
    const numRatio = significantNums.length > 0 ? numHits / significantNums.length : 1
    const exactSubstring =
      normInspect.length >= 24 &&
      normPage.includes(normInspect.slice(0, Math.min(48, normInspect.length)))

    const isStrongMatch =
      exactSubstring ||
      (uniqueTokens.length >= 3 && tokenHits >= 3 && tokenRatio >= 0.55 && (significantNums.length === 0 || numHits >= Math.min(2, significantNums.length))) ||
      (uniqueTokens.length >= 2 && tokenRatio >= 0.7 && (significantNums.length === 0 || (significantNums.length >= 1 && numRatio >= 0.8)))

    if (isStrongMatch) {
      const score = (exactSubstring ? 100 : 0) + tokenRatio * 60 + numRatio * 40
      if (score > bestScore) {
        bestScore = score
        bestPage = p.page
      }
    }
  }

  return bestPage ? { isTextbook: true, matchedPage: bestPage } : { isTextbook: false }
}
