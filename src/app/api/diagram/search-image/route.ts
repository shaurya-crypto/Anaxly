import { NextRequest, NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import {
  extractSubstantiveTokens,
  isImageRelevantToQuery,
  isSafeEducationalImage,
  tokenMatchesTarget,
} from '@/lib/diagramImageFilter'

interface ImageResult {
  url: string
  title: string
  description: string
  width: number
  height: number
  source?: string
  license?: string
  licenseUrl?: string
  attribution?: string
  fallbackUrl?: string
}

// Optional Openverse OAuth2 token cache (anonymous fallback works cleanly up to 200/day)
let openverseTokenCache: { token: string; expiresAt: number } | null = null

async function getOpenverseAuthHeaders(): Promise<Record<string, string>> {
  const baseHeaders: Record<string, string> = {
    'User-Agent': WIKIMEDIA_USER_AGENT,
    Accept: 'application/json',
  }
  const clientId = process.env.OPENVERSE_CLIENT_ID
  const clientSecret = process.env.OPENVERSE_CLIENT_SECRET
  if (!clientId || !clientSecret) return baseHeaders

  if (openverseTokenCache && Date.now() < openverseTokenCache.expiresAt - 60_000) {
    return { ...baseHeaders, Authorization: `Bearer ${openverseTokenCache.token}` }
  }
  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    })
    const res = await fetch('https://api.openverse.org/v1/auth_tokens/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': WIKIMEDIA_USER_AGENT },
      body: body.toString(),
      signal: AbortSignal.timeout(3000),
    })
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      if (data?.access_token) {
        openverseTokenCache = {
          token: String(data.access_token),
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        }
        return { ...baseHeaders, Authorization: `Bearer ${openverseTokenCache.token}` }
      }
    }
  } catch {
    // Fall back to anonymous tier
  }
  return baseHeaders
}

function stripHtmlTags(raw?: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isWikimediaHost(url: string): boolean {
  return /(?:^|\.)(?:wikimedia|wikipedia|wikidata)\.org$/i.test((() => {
    try {
      return new URL(url).hostname
    } catch {
      return ''
    }
  })())
}

// In-memory cache for fast repeated queries (24-hour TTL for positive hits, 15s for empty)
const imageSearchCache = new Map<string, { timestamp: number; images: ImageResult[] }>()
const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours
const EMPTY_CACHE_TTL_MS = 15 * 1000 // 15 seconds for empty results
const MAX_CACHE_ENTRIES = 500

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const WIKIMEDIA_USER_AGENT =
  'SobiAITutor/2.0 (https://sobi-ai-tutor.edu; mailto:support@sobi-ai-tutor.edu)'

function sanitizeTitle(raw: string): string {
  return raw
    .replace(/^File:/i, '')
    .replace(/\.[a-zA-Z0-9]{3,4}$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/[\(\)\[\]\{\}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Checks if a URL points to an unsupported non-browser format (e.g. TIFF, PSD, PDF, EPS).
 */
function isDisallowedExtension(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    return (
      pathname.endsWith('.tif') ||
      pathname.endsWith('.tiff') ||
      pathname.endsWith('.psd') ||
      pathname.endsWith('.eps') ||
      pathname.endsWith('.ai') ||
      pathname.endsWith('.djvu') ||
      pathname.endsWith('.pdf')
    )
  } catch {
    const lower = url.toLowerCase().split('?')[0]
    return (
      lower.endsWith('.tif') ||
      lower.endsWith('.tiff') ||
      lower.endsWith('.psd') ||
      lower.endsWith('.eps') ||
      lower.endsWith('.ai') ||
      lower.endsWith('.djvu') ||
      lower.endsWith('.pdf')
    )
  }
}

/**
 * Fast low-latency image link verification (2.5s timeout, parallel execution).
 * Tests HEAD first; if server rejects with 403 or 405, falls back to a 1KB range GET.
 * Strictly verifies browser-renderable image formats (JPEG, PNG, WebP, SVG, AVIF, GIF).
 */
async function verifyImageLink(url: string): Promise<boolean> {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return false
  if (isDisallowedExtension(url)) return false

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const requestUa = isWikimediaHost(url) ? WIKIMEDIA_USER_AGENT : BROWSER_USER_AGENT

    let res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: {
        'User-Agent': requestUa,
        Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      },
    })

    // If server rejects HEAD (e.g. 403 Forbidden or 405 Method Not Allowed), retry with a partial Range GET
    if (res.status === 403 || res.status === 405) {
      res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': requestUa,
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          Range: 'bytes=0-1024',
        },
      })
    }

    clearTimeout(timer)
    if (!res.ok && res.status !== 206 && res.status !== 304) return false

    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    const contentLength = Number(res.headers.get('content-length') || '0')
    
    // Explicitly reject non-renderable media
    if (
      contentType.includes('tiff') ||
      contentType.includes('djvu') ||
      contentType.includes('photoshop') ||
      contentType.includes('pdf') ||
      contentType.includes('postscript')
    ) {
      return false
    }

    // Reject tiny tracking pixels / 1x1 / micro icons for raster images
    if (!contentType.includes('svg') && contentLength > 0 && contentLength < 4000) {
      return false
    }

    return (
      contentType.startsWith('image/') ||
      contentType.includes('svg')
    )
  } catch {
    return false
  }
}

/**
 * Educational Domain Scoring:
 * Copyright-safe licensing mandate: Wikipedia PageImages & Wikimedia Commons FIRST, Openverse CC SECOND.
 */
function scoreEducationalImage(url: string, title: string, query: string, source?: string): number {
  let score = 0
  const lowerUrl = url.toLowerCase()
  const lowerTitle = title.toLowerCase()
  const lowerSource = (source || '').toLowerCase()
  const target = `${lowerTitle} ${lowerUrl}`

  // 1. Authoritative openly licensed sources prioritized (prefer Wikimedia Commons / SVGs over generic Wikipedia lead photos for diagrams)
  if (lowerSource.includes('wikimedia')) {
    score += 70
  } else if (lowerSource.includes('wikipedia')) {
    score += 55
  } else if (lowerSource.includes('openverse')) {
    score += 40
  }

  // Heavy penalty for historical/vintage non-diagram photography on conceptual academic queries
  if (/\b(?:muybridge|horse|gallop|stallion|portrait|painting|sculpture|statue|sepia|cabinet card|monument)\b/i.test(target)) {
    score -= 220
  }

  // Exact Query Token Match Ratio using word-boundary/stem matching (Up to +80 points)
  const queryTokens = extractSubstantiveTokens(query)

  if (queryTokens.length > 0) {
    const matchedCount = queryTokens.filter((tok) => tokenMatchesTarget(tok, target)).length
    const ratio = matchedCount / queryTokens.length
    score += Math.round(ratio * 80)
    if (matchedCount === queryTokens.length) {
      score += 35
    }
  }

  // Bonus ONLY for genuinely clean academic & encyclopedic visual publishers (+45 points)
  if (
    lowerUrl.includes('openstax.org') ||
    lowerUrl.includes('libretexts.org') ||
    lowerUrl.includes('physicsclassroom.com') ||
    lowerUrl.includes('khanacademy.org') ||
    lowerUrl.includes('britannica.com') ||
    lowerUrl.includes('sciencedirect.com') ||
    lowerUrl.includes('phet.colorado.edu') ||
    lowerUrl.includes('ck12.org') ||
    lowerUrl.includes('geogebra.org') ||
    lowerUrl.includes('mathopenref.com') ||
    lowerUrl.includes('wikimedia.org') ||
    lowerUrl.includes('wikipedia.org') ||
    lowerUrl.includes('ncert.nic.in') ||
    lowerUrl.includes('.edu') ||
    lowerUrl.includes('.gov') ||
    lowerUrl.includes('.ac.in')
  ) {
    score += 45
  }

  // Heavy penalty for stock watermarks, coaching blogs, and test-prep sites (-200 points)
  const isCoachingWatermark =
    /shutterstock|istock|alamy|dreamstime|123rf|getty|vecteezy|freepik|pngtree|sciencephoto|biorender|watermark|clearias|drishtiias|insightsonindia|byjus|toppr|vedantu|testbook|embibe|doubtnut|physicswallah|pw\.live|unacademy|geeksforgeeks|learncbse|sarthaks|shaalaa|jagranjosh|adda247|quizlet|nagwa|brainly/i.test(
      target
    )
  if (isCoachingWatermark) {
    score -= 200
  }

  // Penalize overly advanced vector trig/calculus diagrams when searching simple / Class 9-10 topics
  const lowerQuery = query.toLowerCase()
  if (/\b(?:simple|class\s*9|class\s*10|school|beginner|basic)\b/.test(lowerQuery)) {
    if (/\b(?:cos\s*theta|dot\s*product|vector\s*resolution|calculus|integral|differential|tensor)\b/i.test(target)) {
      score -= 90
    }
    if (/\b(?:ncert|class\s*9|class\s*10|simple|basic|kids|school)\b/i.test(target)) {
      score += 25
    }
  }

  // High authority encyclopedic institutions
  if (lowerUrl.includes('openstax.org') || lowerUrl.includes('khanacademy.org')) score += 20
  if (lowerUrl.includes('libretexts.org') || lowerUrl.includes('sciencedirect.com')) score += 15

  // Diagram / vector / formula / experiment keywords in title or URL (+30 points)
  if (/diagram|schematic|ray diagram|cross section|ultrastructure|circuit|apparatus|truth table|logic diagram|geometry|graph|labeled|labelled|micrograph/i.test(target)) score += 30
  if (/experiment|observation|microscope|vector|formula|proof|solution|concept|textbook/i.test(target)) score += 15

  // Prefer clean vector / diagram web formats (.svg wins strongly for schematic clarity)
  if (lowerUrl.endsWith('.svg') || lowerUrl.includes('.svg/')) {
    score += 35
  } else if (lowerUrl.endsWith('.png') || lowerUrl.endsWith('.webp')) {
    score += 15
  } else if (/\b(?:diagram|vector|circuit|optics|ray|kinematics|displacement|velocity)\b/i.test(query) && (lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg'))) {
    score -= 35
  }

  // Penalty for generic lifestyle / blog / decorative images without diagram/educational terms
  const hasEducationalTerm = /diagram|schematic|chart|graph|figure|illustration|microscope|experiment|formula|geometry|ray|circuit|equation|anatomy|structure|labeled/i.test(target)
  if (!hasEducationalTerm) {
    score -= 40
  }

  // Heavy negative penalty for low-quality PPT slide decks, clip art, and ad scrapers (-80 points)
  const isSlideSpam =
    lowerUrl.includes('slideserve.com') ||
    lowerUrl.includes('slidesharecdn.com') ||
    lowerUrl.includes('slideshare.net') ||
    lowerUrl.includes('slideplayer.com') ||
    lowerUrl.includes('slidetodoc.com') ||
    lowerUrl.includes('clipart') ||
    lowerUrl.includes('factmyth.com') ||
    lowerUrl.includes('facts.net') ||
    lowerTitle.includes('powerpoint') ||
    lowerTitle.startsWith('ppt -') ||
    lowerTitle.includes('slide presentation') ||
    lowerTitle.includes('worksheet')
  if (isSlideSpam) {
    score -= 80
  }

  // Strict negative penalty for political ballot propositions, election results, party politics
  const isPoliticalSpam = /\b(?:proposition\s*\d+|ballot|election|referendum|county results|voter|campaign|caucus|primary)\b/i.test(lowerTitle)
  if (isPoliticalSpam) {
    score -= 150
  }

  // Clean real free Search Engine slight tie-breaker (+10) when not watermarked/slide/political spam
  if ((source || '').startsWith('Web Search Engine') && !isCoachingWatermark && !isSlideSpam && !isPoliticalSpam) {
    score += 10
  }

  return score
}

/**
 * Intelligent query sanitization:
 * Distills raw activity titles (e.g. "Activity 2.1: Onion Epidermal Peel Mount")
 * into prioritized, high-accuracy queries for both broad web search and encyclopedic archives.
 */
function extractSmartImageSearchQueries(raw: string): string[] {
  const queries: string[] = []
  if (!raw || !raw.trim()) return queries
  // Preserve school/SEO prefix stripper for Wikimedia/Wikipedia/Openverse precision
  const stripGradeSeoNoise = (text: string) =>
    text
      .replace(/\b(?:simple|school\s*level|explanation|ncert|cbse|icse|class\s*(?:9|10|11|12))\b/gi, ' ')
      .replace(/[\(\)\[\]\{\}]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

  const clean = stripGradeSeoNoise(raw.trim().replace(/^["']|["']$/g, '')) || raw.trim().replace(/^["']|["']$/g, '')

  // 1. Strip curriculum prefixes like "Activity 2.1: ", "Concept 3: ", "Module 1 - "
  const strippedPrefix = clean
    .replace(/^(?:Activity|Concept|Module|Experiment|Lab|Chapter|Section)\s*[\d\.]*\s*[:\-\)]?\s*/i, '')
    .replace(/[\(\)\[\]\{\}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // 2. Colon split handling: examine both sides of colon for substantive topics
  const colonParts = clean.split(':').map((s) => s.trim()).filter(Boolean)
  for (const part of [...colonParts].reverse()) {
    const cleanPart = part
      .replace(/^(?:Activity|Concept|Module|Experiment|Lab|Chapter|Section)\s*[\d\.]*\s*/i, '')
      .replace(/[\(\)\[\]\{\}]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    
    const isGeneric =
      /^(?:part|step|subpart|case|fig|figure|section|table|row|col)\s*[\d\w\.]*$/i.test(cleanPart) ||
      /^\d+[\.\d]*$/.test(cleanPart)
    
    if (cleanPart.length >= 3 && !isGeneric) {
      queries.push(cleanPart)
    }
  }

  // 3. Parenthetical expression extraction (e.g. "Activity 10.1 (Concave Mirror)" -> "Concave Mirror")
  const parenMatches = clean.match(/\(([^\)]+)\)/g)
  if (parenMatches) {
    for (const pm of parenMatches) {
      const inside = pm
        .replace(/[\(\)]/g, '')
        .replace(/^(?:activity|module|step|exp|experiment)\s*[\d\.]*/i, '')
        .replace(/\s+/g, ' ')
        .trim()
      const isGeneric =
        /^(?:part|step|subpart|case|fig|figure)\s*[\d\w\.]*$/i.test(inside) ||
        /^\d+[\.\d]*$/.test(inside)
      if (inside.length >= 3 && !isGeneric) {
        queries.push(inside)
      }
    }
  }

  if (strippedPrefix.length >= 3 && !queries.includes(strippedPrefix)) {
    queries.push(strippedPrefix)
  }

  // 4. Domain-specific keyword enrichment (Biology, Physics, Chemistry NCERT/CBSE curriculum)
  const expanded: string[] = []
  for (const q of queries) {
    const lq = q.toLowerCase()
    // Onion epidermal peel / cells
    if (lq.includes('onion') && (lq.includes('peel') || lq.includes('mount') || lq.includes('epiderm'))) {
      expanded.push('Onion peel cells under microscope')
      expanded.push('Onion epidermal peel mount')
      expanded.push('onion peel cells')
    }
    // Cheek epithelial cells
    else if (lq.includes('cheek') && (lq.includes('cell') || lq.includes('mount') || lq.includes('epithel'))) {
      expanded.push('Human cheek cells under microscope')
      expanded.push('Cheek epithelial cells methylene blue')
      expanded.push('cheek cells microscope')
    }
    // Robert Hooke cork cells
    else if (lq.includes('cork') || lq.includes('hooke')) {
      expanded.push('Robert Hooke cork cells Micrographia 1665')
      expanded.push('cork cells under microscope')
    }
    // Plant cell wall ultrastructure
    else if (lq.includes('cell wall')) {
      expanded.push('Plant cell wall ultrastructure diagram')
      expanded.push('plant cell wall structure')
    }
    // Stomata & guard cells
    else if (lq.includes('stomata') || lq.includes('guard cell')) {
      expanded.push('Leaf stomata guard cells under microscope')
      expanded.push('stomata peel microscope')
    }
    // Organelles
    else if (lq.includes('chloroplast')) {
      expanded.push('Chloroplast structure diagram')
      expanded.push('chloroplast ultrastructure')
    } else if (lq.includes('mitochondri')) {
      expanded.push('Mitochondria structure diagram')
    } else if (lq.includes('nucleus') && !lq.includes('atom')) {
      expanded.push('Cell nucleus structure diagram')
    }
    // Compound microscope optical path
    else if (lq.includes('microscope') && (lq.includes('compound') || lq.includes('optical') || lq.includes('path') || lq.includes('ray'))) {
      expanded.push('Compound microscope optical path ray diagram')
      expanded.push('compound microscope parts labeled diagram')
    }
    // Ray optics / reflection / refraction / mirrors / lenses
    else if (lq.includes('reflection') && (lq.includes('mirror') || lq.includes('law') || lq.includes('plane'))) {
      expanded.push('Reflection of light at plane mirror diagram')
      expanded.push('laws of reflection ray diagram')
    } else if (lq.includes('refraction') && (lq.includes('glass') || lq.includes('slab'))) {
      expanded.push('Refraction through glass slab ray diagram')
    } else if (lq.includes('concave mirror') || lq.includes('convex mirror')) {
      expanded.push(`${q.replace(/[\(\)]/g, '').trim()} ray diagram`)
    }
    // Electric circuits / Ohm's law
    else if (lq.includes('ohm') || (lq.includes('circuit') && lq.includes('electric'))) {
      expanded.push("Ohm's law circuit diagram")
      expanded.push('simple electric circuit diagram')
    }
    // Xylem & Phloem
    else if (lq.includes('xylem') || lq.includes('phloem')) {
      expanded.push(`${q} tissue microscope slide`)
    }
    // General mount / peel / specimen -> add "under microscope"
    else if (/mount|peel|specimen|slide|stain/i.test(q) && !lq.includes('microscope')) {
      expanded.push(`${q} under microscope`)
    }
    // Propositional logic & truth tables
    else if (lq.includes('proposition') || (lq.includes('statement') && (lq.includes('truth') || lq.includes('logic')))) {
      expanded.push('Propositional logic truth table diagram')
      expanded.push('truth table logic diagram')
      expanded.push('statement proposition logic')
    }
    // Quadrilaterals & parallelograms
    else if (lq.includes('quadrilateral') || lq.includes('parallelogram')) {
      expanded.push('Parallelogram properties geometry diagram')
      expanded.push('types of quadrilaterals geometry diagram')
    }
    // Linear equations
    else if (lq.includes('linear equation') || (lq.includes('linear') && lq.includes('graph'))) {
      expanded.push('Linear equation in two variables graph diagram')
      expanded.push('graph of linear equation coordinate plane')
    }
    // Surface areas and volumes
    else if (lq.includes('surface area') || lq.includes('volume') || lq.includes('cylinder') || lq.includes('cone')) {
      expanded.push('Surface area volume cylinder cone formula diagram')
    }
    // Statistics & Data
    else if (lq.includes('frequency polygon') || lq.includes('histogram') || lq.includes('statistics')) {
      expanded.push('Histogram frequency polygon statistics diagram')
    }
  }

  // Combine queries: if the caller provided a detailed query (>= 4 words), prioritize it first
  const cleanStripped = clean.replace(/[\(\)\[\]\{\}]/g, ' ').replace(/\s+/g, ' ').trim()
  const isDetailedCallerQuery = cleanStripped.split(' ').length >= 4
  const all = isDetailedCallerQuery
    ? [cleanStripped, ...queries, ...expanded]
    : [...expanded, ...queries, cleanStripped]

  // Filter and deduplicate preserving priority order
  const seen = new Set<string>()
  const finalQueries: string[] = []
  for (const item of all) {
    const trimmed = item.replace(/[\(\)\[\]\{\}]/g, ' ').replace(/\s+/g, ' ').trim()
    const lower = trimmed.toLowerCase()
    if (trimmed.length >= 3 && !seen.has(lower)) {
      seen.add(lower)
      finalQueries.push(trimmed)
    }
  }

  return finalQueries
}

/**
 * TIER 1A: Wikipedia PageImages API (Commons-hosted CC/PD images only; rejects /wikipedia/en/ Fair Use).
 * High-resolution lead illustrations and scientific diagrams from encyclopedic articles.
 */
async function searchWikipediaPageImages(query: string, limit: number = 6): Promise<ImageResult[]> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      query
    )}&gsrlimit=${Math.max(limit, 6)}&prop=pageimages&pithumbsize=1200&format=json`

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': WIKIMEDIA_USER_AGENT,
        Accept: 'application/json',
      },
    })
    clearTimeout(timer)
    if (!res.ok) return []

    const data = await res.json().catch(() => ({}))
    const pages = Object.values<any>(data.query?.pages || {})
    const results: ImageResult[] = []

    for (const page of pages) {
      const thumbUrl = page.thumbnail?.source
      if (!thumbUrl || isDisallowedExtension(thumbUrl)) continue
      // Strictly reject local English Wikipedia non-free/Fair-Use uploads
      if (thumbUrl.includes('/wikipedia/en/')) continue

      const title = sanitizeTitle(page.title || query)
      if (!isSafeEducationalImage(title, thumbUrl)) {
        continue
      }
      if (!isImageRelevantToQuery(query, title, thumbUrl)) {
        continue
      }

      results.push({
        url: thumbUrl,
        title,
        description: `Wikipedia visual: ${title}`,
        width: page.thumbnail?.width || 800,
        height: page.thumbnail?.height || 600,
        source: 'Wikipedia PageImages',
        license: 'CC / Public Domain (Wikimedia Commons)',
        attribution: title,
      })

      if (results.length >= limit) break
    }

    return results
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('[searchWikipediaPageImages notice]:', err?.message || err)
    }
    return []
  }
}

/**
 * TIER 2: Openverse Creative Commons API (strict commercial & modification CC/PD filter).
 * Clean, openly licensed educational media with attribution & thumbnail fallback.
 */
async function searchOpenverse(query: string, limit: number = 8): Promise<ImageResult[]> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3500)
    const fetchLimit = Math.min(Math.max(limit * 2, 10), 20)
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
      query
    )}&license_type=commercial,modification&page_size=${fetchLimit}`

    const headers = await getOpenverseAuthHeaders()
    const res = await fetch(url, {
      signal: controller.signal,
      headers,
    })
    clearTimeout(timer)
    if (res.status === 429) {
      console.warn('[searchOpenverse notice]: Openverse rate limit (429) reached; relying on Wikimedia/Wikipedia')
      return []
    }
    if (!res.ok) return []

    const data = await res.json().catch(() => ({}))
    const rawResults = data.results || []
    const results: ImageResult[] = []

    for (const r of rawResults) {
      const candidateUrl = r.url || r.thumbnail
      if (!candidateUrl || isDisallowedExtension(candidateUrl)) continue
      const title = sanitizeTitle(String(r.title || query))
      if (!isSafeEducationalImage(title, candidateUrl, r.foreign_landing_url, r.attribution)) {
        continue
      }
      if (!isImageRelevantToQuery(query, title, candidateUrl, r.attribution)) {
        continue
      }

      const w = r.width || 0
      const h = r.height || 0
      if ((w > 0 && w < 250) || (h > 0 && h < 200)) continue

      const licenseLabel = [r.license ? `CC ${String(r.license).toUpperCase()}` : '', r.license_version]
        .filter(Boolean)
        .join(' ')
      const creatorName = stripHtmlTags(r.creator)
      const credit = creatorName && licenseLabel ? `${creatorName} (${licenseLabel})` : r.attribution || title

      results.push({
        url: candidateUrl,
        fallbackUrl: r.thumbnail && r.thumbnail !== candidateUrl ? String(r.thumbnail) : undefined,
        title,
        description: r.attribution || r.title || 'Openverse Creative Commons Visual',
        width: w || 800,
        height: h || 600,
        source: 'Openverse',
        license: licenseLabel || 'Creative Commons',
        licenseUrl: r.license_url || undefined,
        attribution: credit,
      })
    }

    return results
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('[searchOpenverse notice]:', err?.message || err)
    }
    return []
  }
}

/**
 * TIER 1B: Wikimedia Commons API (extmetadata license/artist extraction).
 * Encyclopedic repository with filetype filtering for clean educational vector drawings and photos.
 */
async function searchWikimediaCommons(query: string, limit: number = 8): Promise<ImageResult[]> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const fetchLimit = Math.min(Math.max(limit * 2, 10), 20)

    // Append filetype filter if not present to prioritize clean diagrams and avoid book PDFs
    const searchQuery = query.includes('filetype:') ? query : `${query} filetype:bitmap|drawing`
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      searchQuery
    )}&gsrnamespace=6&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json&gsrlimit=${fetchLimit}`

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': WIKIMEDIA_USER_AGENT,
        Accept: 'application/json',
      },
    })
    clearTimeout(timer)
    if (!res.ok) return []

    const data = await res.json().catch(() => ({}))
    const pages = data.query?.pages || {}
    const results: ImageResult[] = []

    for (const page of Object.values<any>(pages)) {
      const info = page.imageinfo?.[0]
      if (!info?.url || isDisallowedExtension(info.url)) continue

      const mime = (info.mime || '').toLowerCase()
      // Only accept browser web image formats
      if (!mime.startsWith('image/') || mime.includes('tiff') || mime.includes('djvu')) {
        continue
      }

      const meta = info.extmetadata || {}
      const licenseShort = stripHtmlTags(meta.LicenseShortName?.value)
      if (/fair\s*use|non-?free|all\s*rights\s*reserved/i.test(licenseShort)) {
        continue
      }
      const artist = stripHtmlTags(meta.Artist?.value)
      const licenseUrl = stripHtmlTags(meta.LicenseUrl?.value)
      const credit = [artist, licenseShort].filter(Boolean).join(' · ') || undefined

      const title = sanitizeTitle(page.title || query)
      if (!isSafeEducationalImage(title, info.url, undefined, artist)) {
        continue
      }
      if (!isImageRelevantToQuery(query, title, info.url)) {
        continue
      }

      const isSvg = mime === 'image/svg+xml'
      const w = info.width || 0
      const h = info.height || 0

      if (!isSvg && w > 0 && h > 0 && Math.max(w, h) < 300) {
        continue
      }

      results.push({
        url: info.url,
        title,
        description: `Wikimedia Commons scientific asset: ${title}`,
        width: isSvg ? Math.max(w, 800) : (w || 800),
        height: isSvg ? Math.max(h, 600) : (h || 600),
        source: 'Wikimedia Commons',
        license: licenseShort || 'CC / Public Domain',
        licenseUrl: licenseUrl || undefined,
        attribution: credit || title,
      })
      if (results.length >= limit) break
    }

    return results
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('[searchWikimediaCommons notice]:', err?.message || err)
    }
    return []
  }
}

/**
 * Lightweight fail-open multimodal quality inspection using gemini-2.5-flash-lite.
 * Rejects raster candidates containing visible watermarks, website URLs, dense paragraph
 * text walls, or promotional banners while allowing short neat diagram labels.
 */
async function inspectImageQualityWithFlashLite(
  img: ImageResult,
  query: string
): Promise<boolean> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return true

  const lowerUrl = img.url.toLowerCase()
  // Skip SVG files (Gemini inlineData expects raster MIME types) and official Wikimedia/Wikipedia SVGs
  if (lowerUrl.endsWith('.svg') || lowerUrl.includes('.svg?')) {
    return true
  }

  try {
    const imgRes = await fetch(img.url, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(1800),
    })
    if (!imgRes.ok) return true

    const contentType = (imgRes.headers.get('content-type') || '').toLowerCase()
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      return true
    }

    const buf = Buffer.from(await imgRes.arrayBuffer())
    if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
      return true
    }

    const mimeType = contentType.split(';')[0].trim()
    const ai = new GoogleGenAI({ apiKey })

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash-lite',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: buf.toString('base64'),
                },
              },
              {
                text: `Inspect this educational diagram candidate for the topic "${query}". Return JSON {"clean": boolean, "reason": string}. Set clean=false if: (1) there is ANY visible watermark, stock-photo stamp/grid, website logo, badge, URL, or copyright mark anywhere (e.g. Shutterstock, Alamy, iStock, Dreamstime, Getty, Freepik, BioRender, SciencePhoto, ClearIAS, BYJU'S, Toppr, Vedantu, Testbook, GeeksforGeeks, PhysicsWallah, "©", ".com", ".in"), (2) it has dense multi-sentence paragraph text walls, promotional banners, or PPT slide headers, (3) it is inaccurate, off-topic, blurry/unreadable, a meme, a vintage/historical photograph (e.g. horses in motion, sepia plates, portraits, statues, paintings), or a generic non-diagram stock photo unrelated to "${query}", or (4) "${query}" asks for simple/Class 9/Class 10 and the image shows advanced college trig like "F cos θ" or vector calculus. Clean uncluttered educational diagrams or authentic microscope/apparatus photos clearly depicting "${query}" with short neat labels must be clean=true.`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.0,
          maxOutputTokens: 160,
        },
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3200)),
    ])

    if (!response || !response.text) return true
    const cleanJsonText = response.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    const rawParsed = JSON.parse(cleanJsonText)
    const parsed = Array.isArray(rawParsed) ? rawParsed[0] : rawParsed
    if (typeof parsed?.clean === 'boolean' && parsed.clean === false) {
      console.info(`[search-image] Rejected candidate (${img.url}): ${parsed.reason || 'watermark/text-wall'}`)
      return false
    }
    return true
  } catch {
    // Fail-open on network/timeout/JSON errors so search never stalls
    return true
  }
}

/**
 * Executes Fast Parallel Copyright-Safe Image Search:
 * 1. Wikipedia PageImages (Commons-hosted CC/PD) & Wikimedia Commons PRIMARY.
 * 2. Openverse (commercial + modification CC/PD) SECONDARY.
 * 3. Verifies top candidate links in parallel (including Openverse thumbnail fallback).
 */
async function getVerifiedImages(cleanQuery: string, limit: number): Promise<ImageResult[]> {
  const candidateQueries = extractSmartImageSearchQueries(cleanQuery)
  const primaryQuery = candidateQueries[0] || cleanQuery

  // Strictly <= 3 concurrent fetches: Wikipedia PageImages, Wikimedia Commons, and Openverse CC
  const [wikiPageRes, wikimediaRes, openverseRes] = await Promise.allSettled([
    searchWikipediaPageImages(primaryQuery, limit),
    searchWikimediaCommons(primaryQuery, limit),
    searchOpenverse(primaryQuery, limit),
  ])

  const candidates: ImageResult[] = []
  const seenUrls = new Set<string>()

  const pushUnique = (list: ImageResult[]) => {
    for (const img of list) {
      if (!seenUrls.has(img.url)) {
        seenUrls.add(img.url)
        candidates.push(img)
      }
    }
  }

  if (wikiPageRes.status === 'fulfilled') pushUnique(wikiPageRes.value)
  if (wikimediaRes.status === 'fulfilled') pushUnique(wikimediaRes.value)
  if (openverseRes.status === 'fulfilled') pushUnique(openverseRes.value)

  // If primary query yielded zero candidates and a secondary refined query exists, try secondary across all 3 sources
  if (candidates.length === 0 && candidateQueries.length > 1) {
    const secondaryQuery = candidateQueries[1]
    const [secWiki, secCommons, secOpenverse] = await Promise.allSettled([
      searchWikipediaPageImages(secondaryQuery, limit),
      searchWikimediaCommons(secondaryQuery, limit),
      searchOpenverse(secondaryQuery, limit),
    ])
    if (secWiki.status === 'fulfilled') pushUnique(secWiki.value)
    if (secCommons.status === 'fulfilled') pushUnique(secCommons.value)
    if (secOpenverse.status === 'fulfilled') pushUnique(secOpenverse.value)
  }

  if (candidates.length === 0) {
    return []
  }

  candidates.sort((a, b) => {
    const scoreA = scoreEducationalImage(a.url, a.title, primaryQuery, a.source)
    const scoreB = scoreEducationalImage(b.url, b.title, primaryQuery, b.source)
    return scoreB - scoreA
  })

  // Parallel verification of the top candidates (with fallbackUrl check for Openverse thumbnails)
  const batchToVerify = candidates.slice(0, Math.min(candidates.length, limit * 2))
  const verifications = await Promise.allSettled(
    batchToVerify.map(async (img) => {
      if (await verifyImageLink(img.url)) return { img, ok: true }
      if (img.fallbackUrl && (await verifyImageLink(img.fallbackUrl))) {
        return { img: { ...img, url: img.fallbackUrl, fallbackUrl: undefined }, ok: true }
      }
      return { img, ok: false }
    })
  )

  const verified: ImageResult[] = []
  for (const res of verifications) {
    if (res.status === 'fulfilled' && res.value.ok) {
      verified.push(res.value.img)
      if (verified.length >= Math.max(limit * 2, 5)) break
    }
  }

  // Multimodal visual quality inspection on top 6 verified raster candidates (fail-open on network/API errors, strict on explicit rejections)
  if (verified.length > 0 && process.env.GEMINI_API_KEY) {
    const topToInspect = verified.slice(0, 6)
    const rest = verified.slice(6)
    const inspections = await Promise.allSettled(
      topToInspect.map(async (img) => ({
        img,
        clean: await inspectImageQualityWithFlashLite(img, primaryQuery),
      }))
    )
    const cleanTop: ImageResult[] = []
    let explicitRejections = 0
    inspections.forEach((item, idx) => {
      if (item.status === 'fulfilled') {
        if (item.value.clean) {
          cleanTop.push(item.value.img)
        } else {
          explicitRejections++
        }
      } else {
        cleanTop.push(topToInspect[idx])
      }
    })
    // If all inspected candidates were explicitly rejected as watermarked/inaccurate, do not leak uninspected fallback junk
    if (cleanTop.length === 0 && explicitRejections > 0) {
      return []
    }
    const combined = cleanTop.length >= limit ? cleanTop : [...cleanTop, ...rest]
    return combined.slice(0, limit)
  }

  return verified.slice(0, limit)
}

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    const query = searchParams.get('q') || searchParams.get('query') || ''
    const limit = parseInt(searchParams.get('limit') || '10', 10)

    if (!query.trim()) {
      return NextResponse.json({ success: true, images: [] })
    }

    const cleanQuery = query.trim().replace(/^["']|["']$/g, '')
    const cacheKey = `v7_wiki_openverse:${cleanQuery.toLowerCase()}_${limit}`

    const cached = imageSearchCache.get(cacheKey)
    if (cached) {
      const hasStaleSlide = cached.images.some((img) =>
        /slideserve|slideshare|slideplayer|slidetodoc|factmyth|math-only-math|onlinemath4all|aplustopper|tiwariacademy|vecteezy|pngtree|brainly|chegg|coursehero|studocu|proposition\s*\d+/i.test(`${img.url} ${img.title}`)
      )
      if (!hasStaleSlide) {
        const ttl = cached.images.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS
        if (Date.now() - cached.timestamp < ttl) {
          return NextResponse.json({ success: true, images: cached.images, cached: true })
        }
      } else {
        imageSearchCache.delete(cacheKey)
      }
    }

    const finalImages = await getVerifiedImages(cleanQuery, limit)

    if (imageSearchCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = imageSearchCache.keys().next().value
      if (oldestKey) imageSearchCache.delete(oldestKey)
    }
    imageSearchCache.set(cacheKey, { timestamp: Date.now(), images: finalImages })

    return NextResponse.json({ success: true, images: finalImages })
  } catch (err: any) {
    console.error('search-image GET error:', err)
    return NextResponse.json({ success: false, error: err.message, images: [] }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}))
    const query = body.query || body.q || ''
    const limit = parseInt(body.limit || '10', 10)

    if (!query.trim()) {
      return NextResponse.json({ success: true, images: [] })
    }

    const cleanQuery = query.trim().replace(/^["']|["']$/g, '')
    const cacheKey = `v7_wiki_openverse:${cleanQuery.toLowerCase()}_${limit}`

    const cached = imageSearchCache.get(cacheKey)
    if (cached) {
      const hasStaleSlide = cached.images.some((img) =>
        /slideserve|slideshare|slideplayer|slidetodoc|factmyth|math-only-math|onlinemath4all|aplustopper|tiwariacademy|vecteezy|pngtree|brainly|chegg|coursehero|studocu|proposition\s*\d+/i.test(`${img.url} ${img.title}`)
      )
      if (!hasStaleSlide) {
        const ttl = cached.images.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS
        if (Date.now() - cached.timestamp < ttl) {
          return NextResponse.json({ success: true, images: cached.images, cached: true })
        }
      } else {
        imageSearchCache.delete(cacheKey)
      }
    }

    const finalImages = await getVerifiedImages(cleanQuery, limit)

    if (imageSearchCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = imageSearchCache.keys().next().value
      if (oldestKey) imageSearchCache.delete(oldestKey)
    }
    imageSearchCache.set(cacheKey, { timestamp: Date.now(), images: finalImages })

    return NextResponse.json({ success: true, images: finalImages })
  } catch (err: any) {
    console.error('search-image POST error:', err)
    return NextResponse.json({ success: false, error: err.message, images: [] }, { status: 500 })
  }
}
