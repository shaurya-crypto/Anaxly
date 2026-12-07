/**
 * Shared safety, watermark, and pedagogical relevance filters for online educational image and video search.
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'under', 'from', 'into', 'class', 'ncert', 'cbse',
  'icse', 'diagram', 'figure', 'image', 'picture', 'photo', 'drawing', 'illustration',
  'activity', 'module', 'chapter', 'part', 'step', 'experiment', 'lab', 'section',
  'labeled', 'labelled', 'showing', 'explain', 'understand', 'concept', 'video',
  'animation', 'animated', 'short', 'science', 'maths', 'math',
])

export const HARMFUL_IMAGE_PATTERNS = [
  /\b(?:porn|pornography|sex|sexual|nsfw|erotic|nude|nudity|escort|dating|bikini|lingerie)\b/i,
  /\b(?:gore|murder|corpse|execution|suicide|decapitat|mutilat|bloodshed)\b/i,
  /\b(?:casino|gambling|betting|poker|slots|crypto|bitcoin|forex)\b/i,
  // Stock photo, watermarked vector, and clipart domains
  /\b(?:shutterstock|gettyimages|alamy|dreamstime|123rf|istockphoto|istock|stock-photo|stock\.adobe|adobe\.com\/stock|depositphotos|freepik|vectorstock|canva|cleanpng|vecteezy|pngtree|bigstockphoto|canstockphoto|pond5|megapixl|pixta|agefotostock|superstock|bridgemanimages|sciencephoto|sciencesource|biorender|rawpixel|elements\.envato|envato|storyblocks|pikbest|lovepik|588ku|ibaotu|vcg\.com|quanjing|hellorf)\b/i,
  // Clipart / PNG scraper / watermarked asset farms
  /\b(?:pluspng|pngwing|pngegg|favpng|clipart-library|clipartmax|clipartkey|kindpng|vhv\.rs|kissclipart|subpng|toppng|nicepng|hiclipart|freepngimg|stickpng|seekpng|pngitem|pngkit|dlpng|imgbin)\b/i,
  // Social / UGC / non-diagram image boards
  /\b(?:pinterest\.com|pinimg\.com|quora\.com|reddit\.com|redd\.it|fbcdn\.net|cdninstagram\.com|tiktok\.com|tumblr\.com)\b/i,
  // Watermarked coaching portals, Q&A scrapers, slide farms, and worksheet sites
  /(?:clearias\.com|drishtiias\.com|insightsonindia\.com|byjus\.com|toppr\.com|vedantu\.com|testbook\.com|embibe\.com|doubtnut\.com|pw\.live|physicswallah|allen\.ac\.in|aakash\.ac\.in|unacademy\.com|brainkart\.com|selfstudys\.com|learncbse\.in|studiestoday\.com|ncerthelp\.com|meritnation\.com|examrace\.com|sarthaks\.com|shaalaa\.com|philoid\.com|geeksforgeeks\.org|jagranjosh\.com|adda247\.com|bankersadda\.com|successcds\.net|kopykitab\.com|math-only-math\.com|onlinemath4all\.com|aplustopper\.com|tiwariacademy\.com|extramarks\.com|edurev\.in|zigya\.com|cbselabs\.com|tardigrade\.in|entrancei\.com|quizlet\.com|nagwa\.com|gauthmath\.com|numerade\.com|bartleby\.com|askfilo\.com|teacherspayteachers\.com|twinkl\.|liveworksheets\.com|worksheetfun\.com|k5learning\.com|slideserve\.com|slideshare|slideplayer|slidetodoc|brainly|chegg|coursehero|studocu)/i,
  // Explicit watermark indicators in URL paths, filenames, or titles
  /(?:\bwatermarked?\b|preview[_-]watermark|[_-]wm\b|\/wm\/|shutterstock_|istockphoto-|alamy-|dreamstime-|gettyimages-)/i,
  // Vintage archival plates, historical portraits/statues, and non-diagram museum plates
  /\b(?:muybridge|horse[_\s-]+in[_\s-]+motion|sallie[_\s-]+gardner|cabinet[_\s-]+card|stereoscope|daguerreotype|loc\.gov|gallica\.bnf|europeana)\b/i,
]

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Checks whether a single query token matches the target text cleanly.
 * Uses word-boundary / prefix matching for short tokens (<= 4 chars) so e.g.
 * "cell" does not match "excel" or "cancel", and "ion" does not match "equation".
 */
export function tokenMatchesTarget(token: string, target: string): boolean {
  if (!token) return false
  const escaped = escapeRegex(token)
  if (token.length <= 4) {
    // Allow plural/common suffix (e.g. cell -> cells, ray -> rays, ion -> ions)
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:s|es|ed|ing)?(?:$|[^a-z0-9])`, 'i').test(target)
  }
  return new RegExp(`(?:^|[^a-z0-9])${escaped}`, 'i').test(target) || target.includes(token)
}

export function extractSubstantiveTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
}

export function isSafeEducationalImage(
  title: string,
  url: string,
  sourcePageUrl?: string,
  description?: string
): boolean {
  const combined = `${title} ${url} ${sourcePageUrl || ''} ${description || ''}`.toLowerCase()
  for (const pattern of HARMFUL_IMAGE_PATTERNS) {
    if (pattern.test(combined)) {
      return false
    }
  }
  return true
}

export function isImageRelevantToQuery(
  query: string,
  title: string,
  url: string,
  description?: string
): boolean {
  if (!query || !query.trim()) return true

  const queryTokens = extractSubstantiveTokens(query)
  if (queryTokens.length === 0) return true

  const target = `${title} ${url} ${description || ''}`.toLowerCase()
  const matchedTokens = queryTokens.filter((token) => tokenMatchesTarget(token, target))

  const minRequiredMatches = queryTokens.length >= 4 ? 2 : queryTokens.length >= 2 ? 2 : 1
  if (matchedTokens.length < minRequiredMatches) {
    return false
  }

  // Cross-subject mismatch guards
  const isBiologyQuery = /cell|tissue|organelle|plant|animal|onion|cheek|microscope|epiderm|stomata|xylem|phloem|mitochondri|chloroplast|heart|nephron|neuron/i.test(query)
  if (isBiologyQuery && /hybridization|ch4|alkane|benzene|car|automobile|actor|movie|song|fashion|dress|crypto|meme/i.test(target)) {
    return false
  }

  const isPhysicsOpticsQuery = /mirror|lens|refraction|reflection|prism|light|ray|focal/i.test(query)
  if (isPhysicsOpticsQuery && /cell|tissue|blood|bacteria|organelle|camera\s*price|buy\s*online/i.test(target)) {
    return false
  }

  const isPhysicsOrMathConceptQuery = /\b(?:displacement|velocity|acceleration|kinematics|momentum|force|inertia|friction|gravity|gravitation|work|energy|power|wave|circuit|ohm|resistor|capacitor|magnet|magnetic|vector|scalar|trajectory|projectile|parabola|polynomial|triangle|circle|quadrilateral|trigonometry|coordinate|slope|linear\s+equation)\b/i.test(query)
  if (isPhysicsOrMathConceptQuery && /\b(?:horse|gallop|stallion|mare|equestrian|portrait|painting|sculpture|statue|monument|cemetery|coat\s*of\s*arms|album\s*cover|poster)\b/i.test(target)) {
    return false
  }

  const isChemistryQuery = /atom|molecule|electron|proton|neutron|orbital|covalent|ionic|titration|acid|base|ph\s*scale|periodic|electrolysis/i.test(query)
  if (isChemistryQuery && /\b(?:anime|wallpaper|tattoo|merch|shirt|crypto|nft)\b/i.test(target)) {
    return false
  }

  if (/\b(?:proposition\s*\d+|ballot|election|referendum|county results|voter|campaign|caucus|primary)\b/i.test(target)) {
    if (!/election|ballot|vote|referendum|politics/i.test(query)) {
      return false
    }
  }

  return true
}

/**
 * Parses YouTube duration strings like "4:15", "12:03", "1:05:20" into seconds.
 * Returns null if unparseable (e.g. live streams).
 */
export function parseVideoDurationSeconds(lengthText?: string): number | null {
  if (!lengthText || !lengthText.trim()) return null
  const parts = lengthText.trim().split(':').map((p) => Number(p))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return null
}

const CLICKBAIT_OR_MARATHON_VIDEO_PATTERNS = [
  /\b(?:one\s*shot|full\s*chapter|marathon|maha\s*marathon|complete\s*chapter\s*in)\b/i,
  /\b(?:top\s*\d+\s*(?:mcq|question)|important\s*questions|previous\s*year|pyq|sample\s*paper|paper\s*leak|guess\s*paper)\b/i,
  /\b(?:strategy|motivation|motivational|time\s*table|timetable|95%|99%|100%\s*marks|board\s*exam\s*tips)\b/i,
  /\b(?:deleted\s*syllabus|reduced\s*syllabus|syllabus\s*update|blueprint)\b/i,
]

export function isEducationalVideoClean(
  title: string,
  description: string,
  durationSeconds?: number | null,
  isLive?: boolean
): boolean {
  if (isLive) return false
  // Reject overly long streams/lectures (> 20 min) when looking for focused concept animations
  if (typeof durationSeconds === 'number' && durationSeconds > 20 * 60) {
    return false
  }
  const combined = `${title} ${description}`.toLowerCase()
  for (const pattern of CLICKBAIT_OR_MARATHON_VIDEO_PATTERNS) {
    if (pattern.test(combined)) {
      return false
    }
  }
  return true
}

export function isVideoRelevantToQuery(
  query: string,
  title: string,
  description: string,
  channel?: string
): boolean {
  if (!query || !query.trim()) return true
  const queryTokens = extractSubstantiveTokens(query)
  if (queryTokens.length === 0) return true

  const target = `${title} ${description} ${channel || ''}`.toLowerCase()
  const matched = queryTokens.filter((token) => tokenMatchesTarget(token, target))

  // For multi-word topic queries, require at least 2 substantive tokens (or 1 if query only has 1)
  const minRequired = queryTokens.length >= 2 ? 2 : 1
  if (matched.length < minRequired) {
    return false
  }
  return true
}
