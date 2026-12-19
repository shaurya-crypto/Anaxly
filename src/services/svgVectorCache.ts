import crypto from 'crypto'
import { GoogleGenAI } from '@google/genai'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/utils/supabase/admin'

const EMBEDDING_MODEL = 'gemini-embedding-001'
const EMBEDDING_DIMENSIONS = 768
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface SvgSituationInput {
  moduleId?: string | null
  moduleName?: string | null
  classLevel?: string | null
  subject?: string | null
  topic?: string | null
  conceptName?: string | null
  conceptIndex?: number | null
  title: string
  whatIsShown: string
  triggerQuestion?: string | null
  whatToExplain?: string | null
  classElapsedSeconds?: number | null
}

export interface CachedSvgDiagramRow {
  id: string
  module_id: string | null
  module_name: string
  class_level: string
  subject: string
  topic: string
  concept_name: string
  concept_index: number | null
  diagram_title: string
  what_is_shown: string
  trigger_question: string
  what_to_explain: string
  numeric_tokens: string[]
  canonical_hash: string
  svg_markup: string
  model_used: string
  hit_count: number
  similarity?: number
}

export interface SvgVectorMatchResult {
  hit: boolean
  matchType?: 'exact_hash' | 'vector_global' | 'vector_same_concept'
  similarity?: number
  row?: CachedSvgDiagramRow
  embedding: number[] | null
  canonicalHash: string
  queryTokens: string[]
  rejectedReason?: string
}

export function isUuid(val?: string | null): boolean {
  return Boolean(val && UUID_RE.test(String(val).trim()))
}

function normText(val?: string | null): string {
  return String(val || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const DIAGRAM_FILLER_TOKENS = new Set([
  'diagram', 'schematic', 'illustration', 'image', 'picture', 'chart', 'figure',
  'visual', 'experiment', 'model', 'setup', 'structure', 'showing', 'show', 'give',
  'me', 'for', 'of', 'the', 'a', 'an', 'in', 'on', 'with', 'and', 'to', 'vs', 'versus',
  'educational', 'scientific', 'textbook', 'realistic',
])

export function extractNormalizedDiagramWords(raw?: string | null): string[] {
  const expanded = String(raw || '')
    .replace(/α/g, ' alpha ')
    .replace(/β/g, ' beta ')
    .replace(/γ/g, ' gamma ')
    .replace(/δ/gi, ' delta ')
    .replace(/θ/gi, ' theta ')
    .replace(/λ/gi, ' lambda ')
    .replace(/μ/g, ' mu ')
    .replace(/π/gi, ' pi ')
    .replace(/ω/gi, ' omega ')
    .replace(/\ba-particle/gi, 'alpha particle')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  if (!expanded) return []
  return Array.from(
    new Set(
      expanded
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !DIAGRAM_FILLER_TOKENS.has(w))
    )
  )
}

export function computeTitleKeywordScore(queryText?: string | null, candidateText?: string | null): number {
  const qTokens = extractNormalizedDiagramWords(queryText)
  const cTokens = extractNormalizedDiagramWords(candidateText)
  if (qTokens.length === 0 || cTokens.length === 0) return 0
  const cSet = new Set(cTokens)
  let matches = 0
  for (const t of qTokens) {
    if (cSet.has(t)) matches++
  }
  if (matches === 0) return 0
  const minCoverage = matches / Math.min(qTokens.length, cTokens.length)
  const jaccard = matches / new Set([...qTokens, ...cTokens]).size
  return Math.max(jaccard, minCoverage * 0.92)
}

export function normalizeClassLevel(val?: string | null): string {
  const raw = String(val || '').trim()
  if (!raw) return ''
  const m = raw.match(/\b(9|10|11|12)\b/)
  return m ? `Class ${m[1]}` : raw
}

export function normalizeSubject(val?: string | null): string {
  const s = normText(val)
  if (!s) return ''
  if (s === 'math' || s === 'maths' || s === 'mathematics') return 'Mathematics'
  if (s === 'sci' || s === 'science') return 'Science'
  if (s === 'phy' || s === 'physics') return 'Physics'
  if (s === 'chem' || s === 'chemistry') return 'Chemistry'
  if (s === 'bio' || s === 'biology') return 'Biology'
  return String(val || '').trim()
}

/**
 * Deterministic canonical hash over normalized metadata + visual + trigger specification.
 */
export function buildCanonicalHash(input: SvgSituationInput): string {
  const payload = [
    normText(normalizeClassLevel(input.classLevel)),
    normText(normalizeSubject(input.subject)),
    normText(input.conceptName),
    normText(input.title),
    normText(input.whatIsShown),
    normText(input.triggerQuestion),
  ].join('||')
  return crypto.createHash('sha256').update(payload).digest('hex')
}

/**
 * Concept/module-agnostic hash over normalized class, subject, title, and visual content
 * so identical diagrams hit cache even when triggered across different crash course capsules or rephrased questions.
 */
export function buildCoreSituationHash(input: SvgSituationInput): string {
  const payload = [
    normText(normalizeClassLevel(input.classLevel)),
    normText(normalizeSubject(input.subject)),
    normText(input.title),
    normText(input.whatIsShown),
  ].join('||')
  return crypto.createHash('sha256').update(payload).digest('hex')
}

/**
 * Extracts normalized numeric magnitudes and exclusive qualitative situation qualifiers
 * so semantically close paraphrases never collide when exact numbers or optical/scenario positions differ.
 */
export function extractSituationTokens(rawText: string): string[] {
  const tokens = new Set<string>()
  const normalized = String(rawText || '')
    .toLowerCase()
    .replace(/cent(?:re|er)\s+of\s+curvature/g, 'c')
    .replace(/optical\s+cent(?:re|er)/g, 'o')
    .replace(/principal\s+focus/g, 'f')
    .replace(/\bpole\b/g, 'p')
    .replace(/\s+/g, ' ')
    .trim()

  if (!normalized) return []

  // 1. Numeric values (normalize leading zeros, preserve decimals; capture fractions & signed numbers)
  const numberMatches = normalized.matchAll(/(?:^|[\s(=+\-×,/])(\d+(?:\.\d+)?)\b/g)
  for (const m of numberMatches) {
    const numStr = String(parseFloat(m[1]))
    if (numStr && numStr !== 'NaN') {
      tokens.add(`num:${numStr}`)
    }
  }

  // 2. Exclusive optics device types
  const opticDevices: Array<[RegExp, string]> = [
    [/\bconcave\s+mirror\b/i, 'optic:concave_mirror'],
    [/\bconvex\s+mirror\b/i, 'optic:convex_mirror'],
    [/\bconcave\s+lens\b/i, 'optic:concave_lens'],
    [/\bconvex\s+lens\b/i, 'optic:convex_lens'],
    [/\bplane\s+mirror\b/i, 'optic:plane_mirror'],
  ]
  for (const [re, tag] of opticDevices) {
    if (re.test(normalized)) tokens.add(tag)
  }

  // 3. Exclusive object position in ray diagrams (anchored near "object" so image positions do not conflict)
  const objPosMatch = normalized.match(
    /\bobject(?:\s+is)?(?:\s+placed|\s+kept)?\s+(?:at\s+)?(beyond\s+c|beyond\s+2f|between\s+c\s+and\s+f|between\s+f\s+and\s+c|between\s+2f\s+and\s+f|between\s+f\s+and\s+2f|between\s+f\s+and\s+p|between\s+p\s+and\s+f|between\s+f\s+and\s+o|between\s+o\s+and\s+f|at\s+c|at\s+2f|at\s+f|at\s+infinity)\b/i
  )
  if (objPosMatch?.[1]) {
    let pos = objPosMatch[1].replace(/\s+/g, '_')
    if (pos === 'between_f_and_c') pos = 'between_c_and_f'
    if (pos === 'between_p_and_f') pos = 'between_f_and_p'
    if (pos === 'between_o_and_f') pos = 'between_f_and_o'
    if (pos === 'between_f_and_2f') pos = 'between_2f_and_f'
    tokens.add(`objpos:${pos}`)
  }

  // 4. Exclusive polarity / configuration qualifiers
  const qualifiers: Array<[RegExp, string]> = [
    [/\bin\s+series\b|\bseries\s+circuit\b|\bseries\s+resistor/i, 'cfg:series'],
    [/\bin\s+parallel\b|\bparallel\s+circuit\b|\bparallel\s+resistor/i, 'cfg:parallel'],
    [/\bforward\s+bias/i, 'bias:forward'],
    [/\breverse\s+bias/i, 'bias:reverse'],
    [/\bplant\s+cell\b/i, 'cell:plant'],
    [/\banimal\s+cell\b/i, 'cell:animal'],
    [/\bprokaryotic\b/i, 'cell:prokaryotic'],
    [/\beukaryotic\b/i, 'cell:eukaryotic'],
    [/\bmitosis\b/i, 'div:mitosis'],
    [/\bmeiosis\b/i, 'div:meiosis'],
    [/\baerobic\b/i, 'resp:aerobic'],
    [/\banaerobic\b/i, 'resp:anaerobic'],
    [/\bexothermic\b/i, 'therm:exothermic'],
    [/\bendothermic\b/i, 'therm:endothermic'],
  ]
  for (const [re, tag] of qualifiers) {
    if (re.test(normalized)) tokens.add(tag)
  }

  return Array.from(tokens).sort()
}

function groupTokensByPrefix(tokens: string[]): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>()
  for (const t of tokens) {
    const idx = t.indexOf(':')
    if (idx === -1) continue
    const prefix = t.slice(0, idx)
    const val = t.slice(idx + 1)
    if (!groups.has(prefix)) groups.set(prefix, new Set())
    groups.get(prefix)!.add(val)
  }
  return groups
}

/**
 * Ensures numeric quantities and exclusive qualitative regimes are compatible.
 * Forces a cache miss when numbers differ (e.g. 5 kg vs 12 kg) or regimes differ (beyond_c vs between_f_and_p).
 */
export function areSituationTokensCompatible(queryTokens: string[], cachedTokensRaw: unknown): boolean {
  const cachedTokens = Array.isArray(cachedTokensRaw)
    ? cachedTokensRaw.map((t) => String(t))
    : []

  const qGroups = groupTokensByPrefix(queryTokens)
  const cGroups = groupTokensByPrefix(cachedTokens)

  // Numeric sets: if either specifies numbers, they must contain the exact same numeric set
  const qNums = qGroups.get('num') || new Set<string>()
  const cNums = cGroups.get('num') || new Set<string>()
  if (qNums.size > 0 || cNums.size > 0) {
    if (qNums.size !== cNums.size) return false
    for (const n of qNums) {
      if (!cNums.has(n)) return false
    }
  }

  // Exclusive qualifier groups: if BOTH specify a qualifier in the same group, they must match
  const exclusivePrefixes = ['optic', 'objpos', 'cfg', 'bias', 'cell', 'div', 'resp', 'therm']
  for (const prefix of exclusivePrefixes) {
    const qSet = qGroups.get(prefix)
    const cSet = cGroups.get(prefix)
    if (qSet && qSet.size > 0 && cSet && cSet.size > 0) {
      if (qSet.size !== cSet.size) return false
      for (const val of qSet) {
        if (!cSet.has(val)) return false
      }
    }
  }

  return true
}

/**
 * Validates and sanitizes LLM-generated SVG markup before saving or returning.
 */
export function validateAndSanitizeSvg(rawSvg: string): { valid: boolean; cleanSvg: string; reason?: string } {
  if (!rawSvg || typeof rawSvg !== 'string') {
    return { valid: false, cleanSvg: '', reason: 'empty_svg' }
  }
  let svg = rawSvg
    .replace(/^```(?:xml|svg|html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  const startIdx = svg.indexOf('<svg')
  const endIdx = svg.lastIndexOf('</svg>')
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { valid: false, cleanSvg: '', reason: 'missing_svg_envelope' }
  }
  svg = svg.slice(startIdx, endIdx + 6)

  if (svg.length > 250_000) {
    return { valid: false, cleanSvg: '', reason: 'svg_too_large' }
  }

  // Strip unsafe active elements/handlers
  svg = svg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')

  const primitiveMatches = svg.match(/<(?:path|circle|rect|ellipse|line|polygon|polyline)\b/gi) || []
  if (primitiveMatches.length < 2) {
    return { valid: false, cleanSvg: '', reason: 'insufficient_svg_primitives' }
  }

  // Guarantee viewBox attribute exists
  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 540 280"')
  }

  return { valid: true, cleanSvg: svg }
}

export function buildEmbeddingDocument(input: SvgSituationInput): string {
  const cls = normalizeClassLevel(input.classLevel) || 'School'
  const subj = normalizeSubject(input.subject) || 'General'
  const parts = [
    `Class: ${cls}`,
    `Subject: ${subj}`,
    input.topic ? `Topic: ${input.topic}` : '',
    input.conceptName ? `Concept: ${input.conceptName}` : '',
    `Diagram Title: ${input.title}`,
    `What Is Shown: ${input.whatIsShown}`,
    input.triggerQuestion ? `Trigger Question: ${input.triggerQuestion}` : '',
  ].filter(Boolean)
  return parts.join('\n')
}

export async function embedSvgSituation(text: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey || !text.trim()) return null

  try {
    const ai = new GoogleGenAI({ apiKey })
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    })
    const values = res?.embeddings?.[0]?.values
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) {
      return null
    }
    return values
  } catch (err) {
    console.warn('[SvgVectorCache] Embedding call failed:', err instanceof Error ? err.message : err)
    return null
  }
}

export async function findMatchingSvgInVectorDb(
  input: SvgSituationInput,
  client?: SupabaseClient
): Promise<SvgVectorMatchResult> {
  const canonicalHash = buildCanonicalHash(input)
  const coreHash = buildCoreSituationHash(input)
  const candidateHashes = Array.from(new Set([canonicalHash, coreHash]))
  const situationText = [input.title, input.whatIsShown, input.triggerQuestion || ''].join(' ')
  const queryTokens = extractSituationTokens(situationText)
  const supabase = client || createAdminClient()

  // Gate 1: Exact canonical / core situation hash lookup
  try {
    const { data: exactRow } = await supabase
      .from('svg_diagrams')
      .select(
        'id, module_id, module_name, class_level, subject, topic, concept_name, concept_index, diagram_title, what_is_shown, trigger_question, what_to_explain, numeric_tokens, canonical_hash, svg_markup, model_used, hit_count'
      )
      .in('canonical_hash', candidateHashes)
      .order('hit_count', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (exactRow && exactRow.svg_markup && areSituationTokensCompatible(queryTokens, exactRow.numeric_tokens)) {
      await Promise.resolve(supabase.rpc('increment_svg_diagram_hit', { diagram_id: exactRow.id })).catch(() => {})
      return {
        hit: true,
        matchType: 'exact_hash',
        similarity: 1.0,
        row: exactRow as CachedSvgDiagramRow,
        embedding: null,
        canonicalHash,
        queryTokens,
      }
    }
  } catch (err) {
    console.warn('[SvgVectorCache] Exact hash lookup warning:', err instanceof Error ? err.message : err)
  }

  // Gate 1b: Normalized Title & Scenario Match across rephrased prompts ("a-particle" / "α-Particle", "Experiment" / "Schematic")
  const normClassForExact = normalizeClassLevel(input.classLevel)
  const normSubjForExact = normalizeSubject(input.subject)
  if (input.title.trim()) {
    try {
      let queryBuilder = supabase
        .from('svg_diagrams')
        .select(
          'id, module_id, module_name, class_level, subject, topic, concept_name, concept_index, diagram_title, what_is_shown, trigger_question, what_to_explain, numeric_tokens, canonical_hash, svg_markup, model_used, hit_count'
        )
      if (normClassForExact) queryBuilder = queryBuilder.eq('class_level', normClassForExact)
      if (normSubjForExact) queryBuilder = queryBuilder.eq('subject', normSubjForExact)

      const { data: subjCandidates } = await queryBuilder
        .order('hit_count', { ascending: false })
        .limit(40)

      if (Array.isArray(subjCandidates) && subjCandidates.length > 0) {
        const queryLabelCombined = `${input.title} ${input.triggerQuestion || ''}`.trim()
        const queryWordsCount = extractNormalizedDiagramWords(input.title).length
        let bestRow: CachedSvgDiagramRow | null = null
        let bestScore = 0

        for (const row of subjCandidates as CachedSvgDiagramRow[]) {
          if (!row?.svg_markup) continue
          if (!areSituationTokensCompatible(queryTokens, row.numeric_tokens)) continue

          const titleScore = computeTitleKeywordScore(input.title, row.diagram_title)
          const conceptScore = computeTitleKeywordScore(queryLabelCombined, `${row.diagram_title} ${row.concept_name}`)
          const combinedScore = Math.max(titleScore, conceptScore)
          const exactWhatMatch =
            Boolean(normText(input.whatIsShown)) &&
            normText(row.what_is_shown) === normText(input.whatIsShown)

          const qualifies =
            exactWhatMatch ||
            (queryWordsCount >= 2 && combinedScore >= 0.72) ||
            (normText(row.diagram_title) === normText(input.title))

          if (qualifies && combinedScore > bestScore) {
            bestScore = combinedScore
            bestRow = row
          }
        }

        if (bestRow) {
          await Promise.resolve(supabase.rpc('increment_svg_diagram_hit', { diagram_id: bestRow.id })).catch(() => {})
          return {
            hit: true,
            matchType: 'exact_hash',
            similarity: Math.min(0.99, Math.max(0.95, bestScore)),
            row: bestRow,
            embedding: null,
            canonicalHash,
            queryTokens,
          }
        }
      }
    } catch (err) {
      console.warn('[SvgVectorCache] Core situation lookup warning:', err instanceof Error ? err.message : err)
    }
  }

  // Embed once and search vector DB
  const embeddingDoc = buildEmbeddingDocument(input)
  const embedding = await embedSvgSituation(embeddingDoc)
  if (!embedding) {
    return {
      hit: false,
      embedding: null,
      canonicalHash,
      queryTokens,
      rejectedReason: 'embedding_unavailable',
    }
  }

  const vectorLiteral = `[${embedding.join(',')}]`
  const normClass = normalizeClassLevel(input.classLevel)
  const normSubj = normalizeSubject(input.subject)

  try {
    const { data: candidates, error: rpcErr } = await supabase.rpc('match_svg_diagrams', {
      query_embedding: vectorLiteral,
      filter_class_level: normClass || null,
      filter_subject: normSubj || null,
      match_threshold: 0.78,
      match_count: 10,
    })

    if (rpcErr || !Array.isArray(candidates) || candidates.length === 0) {
      return {
        hit: false,
        embedding,
        canonicalHash,
        queryTokens,
        rejectedReason: rpcErr ? rpcErr.message : 'no_vector_candidates',
      }
    }

    const qConcept = normText(input.conceptName)
    let lastRejected = 'below_gate_threshold'

    for (const row of candidates as CachedSvgDiagramRow[]) {
      const similarity = typeof row.similarity === 'number' ? row.similarity : 0
      const cConcept = normText(row.concept_name)
      const sameConcept =
        Boolean(qConcept && cConcept) &&
        (qConcept === cConcept || qConcept.includes(cConcept) || cConcept.includes(qConcept))
      const titleOverlap = computeTitleKeywordScore(
        `${input.title} ${input.conceptName || ''}`,
        `${row.diagram_title} ${row.concept_name}`
      )

      const semanticPass =
        similarity >= 0.94 ||
        (sameConcept && similarity >= 0.85) ||
        (titleOverlap >= 0.6 && similarity >= 0.79)
      if (!semanticPass) {
        lastRejected = `similarity_${similarity.toFixed(3)}_below_threshold`
        continue
      }

      if (!areSituationTokensCompatible(queryTokens, row.numeric_tokens)) {
        lastRejected = 'situation_tokens_mismatch'
        continue
      }

      await Promise.resolve(supabase.rpc('increment_svg_diagram_hit', { diagram_id: row.id })).catch(() => {})
      return {
        hit: true,
        matchType: similarity >= 0.94 ? 'vector_global' : 'vector_same_concept',
        similarity,
        row,
        embedding,
        canonicalHash,
        queryTokens,
      }
    }

    return {
      hit: false,
      embedding,
      canonicalHash,
      queryTokens,
      rejectedReason: lastRejected,
    }
  } catch (err) {
    console.warn('[SvgVectorCache] Vector lookup warning:', err instanceof Error ? err.message : err)
    return {
      hit: false,
      embedding,
      canonicalHash,
      queryTokens,
      rejectedReason: 'rpc_exception',
    }
  }
}

export async function saveGeneratedSvgToVectorDb(
  params: {
    input: SvgSituationInput
    svgMarkup: string
    modelUsed?: string
    embedding?: number[] | null
    canonicalHash?: string
    queryTokens?: string[]
  },
  client?: SupabaseClient
): Promise<{ saved: boolean; id?: string; reason?: string }> {
  const sanitized = validateAndSanitizeSvg(params.svgMarkup)
  if (!sanitized.valid) {
    return { saved: false, reason: sanitized.reason || 'invalid_svg' }
  }

  const { input } = params
  const canonicalHash = params.canonicalHash || buildCanonicalHash(input)
  const situationText = [input.title, input.whatIsShown, input.triggerQuestion || ''].join(' ')
  const numericTokens = params.queryTokens || extractSituationTokens(situationText)

  let embedding = params.embedding || null
  if (!embedding) {
    embedding = await embedSvgSituation(buildEmbeddingDocument(input))
  }
  if (!embedding || embedding.length !== EMBEDDING_DIMENSIONS) {
    return { saved: false, reason: 'missing_embedding' }
  }

  const supabase = client || createAdminClient()
  const vectorLiteral = `[${embedding.join(',')}]`

  try {
    const { data, error } = await supabase
      .from('svg_diagrams')
      .upsert(
        {
          module_id: isUuid(input.moduleId) ? input.moduleId : null,
          module_name: String(input.moduleName || '').trim(),
          class_level: normalizeClassLevel(input.classLevel),
          subject: normalizeSubject(input.subject),
          topic: String(input.topic || '').trim(),
          concept_name: String(input.conceptName || '').trim(),
          concept_index:
            typeof input.conceptIndex === 'number' && Number.isFinite(input.conceptIndex)
              ? input.conceptIndex
              : null,
          diagram_title: String(input.title || 'Educational Diagram').trim(),
          what_is_shown: String(input.whatIsShown || input.title).trim(),
          trigger_question: String(input.triggerQuestion || '').trim(),
          what_to_explain: String(input.whatToExplain || '').trim(),
          numeric_tokens: numericTokens,
          canonical_hash: canonicalHash,
          embedding: vectorLiteral,
          svg_markup: sanitized.cleanSvg,
          model_used: String(params.modelUsed || '').trim(),
          class_elapsed_seconds:
            typeof input.classElapsedSeconds === 'number' && Number.isFinite(input.classElapsedSeconds)
              ? Math.max(0, Math.round(input.classElapsedSeconds))
              : 0,
        },
        { onConflict: 'canonical_hash' }
      )
      .select('id')
      .single()

    if (error) {
      console.warn('[SvgVectorCache] Upsert warning:', error.message)
      return { saved: false, reason: error.message }
    }
    return { saved: true, id: data?.id }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[SvgVectorCache] Save error:', msg)
    return { saved: false, reason: msg }
  }
}
