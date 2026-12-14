/**
 * Shared safety and pedagogical relevance filters for educational demonstration video search.
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'under', 'from', 'into', 'class', 'ncert', 'cbse',
  'icse', 'diagram', 'figure', 'image', 'picture', 'photo', 'drawing', 'illustration',
  'activity', 'module', 'chapter', 'part', 'step', 'experiment', 'lab', 'section',
  'labeled', 'labelled', 'showing', 'explain', 'understand', 'concept', 'video',
  'animation', 'animated', 'short', 'science', 'maths', 'math',
])

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function tokenMatchesTarget(token: string, target: string): boolean {
  if (!token) return false
  const escaped = escapeRegex(token)
  if (token.length <= 4) {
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
