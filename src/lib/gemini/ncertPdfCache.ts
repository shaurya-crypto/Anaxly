import { createPartFromUri, GoogleGenAI } from '@google/genai'
import { createAdminClient } from '@/utils/supabase/admin'
import { resilientGenerateContent } from '@/lib/geminiResilientGenerate'
import {
  findChapterPdfCandidate,
  loadChapterPdfBuffer,
  type ChapterPdfCandidate,
} from '@/lib/localPdfFinder'

export const CONTEXT_CACHE_MODEL = 'gemini-3.5-flash-lite'
export const MIN_CONTEXT_CACHE_TOKENS = 2048 // Gemini Flash explicit context caching floor
export const FILES_API_REFRESH_MS = 46 * 60 * 60 * 1000 // Refresh before 48h Gemini Files API TTL
export const CACHE_TTL_SECONDS = Math.max(
  1800,
  Math.min(86400, Number(process.env.GEMINI_PDF_CACHE_TTL_SECONDS || 14400) || 14400)
)
const CACHE_BUFFER_MS = 5 * 60 * 1000
const CACHE_RENEW_THRESHOLD_MS = 30 * 60 * 1000

export const SHARED_NCERT_CACHE_SYSTEM_INSTRUCTION = `You are an expert NCERT/CBSE Class 9-12 academic AI engine grounded strictly in the attached NCERT textbook chapter PDF.
CORE INVARIANTS:
1. Ground definitions, laws, theorems, examples, exercises, page citations, reactions, and data strictly in the attached NCERT chapter PDF.
2. Follow the user prompt's exact task, tone, JSON responseSchema (if requested), and pedagogical format without adding conversational filler.
3. Use crisp Unicode math and chemistry typography ONLY (x², x³, √, θ, Δ, π, →, ⇌, ×, ÷, ≤, ≥, ≠, ±, °, H₂O, CO₂). NEVER output raw *, **, ^, or $ delimiters.`

export interface ChapterPdfReference {
  classLevel: string
  subject: string
  chapterTitle: string
  chapterOrderIndex?: number | null
  notesSourceFilename?: string | null
}

export interface ChapterPdfContextResult {
  chapterKey: string
  filename: string
  fileUri: string | null
  cacheName: string | null
  cacheHit: boolean
  tokenCount: number | null
  candidate: ChapterPdfCandidate
}

const gCache = globalThis as typeof globalThis & {
  __anaxlyNcertInFlight?: Map<string, Promise<ChapterPdfContextResult>>
  __anaxlyExplicitCacheBlockedUntil?: number
}
const inFlightContexts = (gCache.__anaxlyNcertInFlight ??= new Map<string, Promise<ChapterPdfContextResult>>())

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isCacheInvalidError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase()
  return (
    msg.includes('cachedcontent') ||
    msg.includes('cached_content') ||
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('expired') ||
    msg.includes('permission')
  )
}

/**
 * Ensures an NCERT chapter PDF is uploaded once to Gemini Files API (<46h TTL)
 * and wrapped in one shared explicit Gemini Context Cache (gemini-2.5-flash, >= 2,048 tokens)
 * across all students and endpoints (Practice Papers, Class Quizzes, Tools, and Tutor Q&A).
 */
export async function getOrCreateChapterPdfContext(params: {
  ai: GoogleGenAI
  chapterRef: ChapterPdfReference
  onlyIfWarmCache?: boolean
  skipExplicitCache?: boolean
}): Promise<ChapterPdfContextResult> {
  const candidate = findChapterPdfCandidate({
    classLevel: params.chapterRef.classLevel,
    subject: params.chapterRef.subject,
    chapterTitle: params.chapterRef.chapterTitle,
    chapterOrderIndex: params.chapterRef.chapterOrderIndex,
    notesSourceFilename: params.chapterRef.notesSourceFilename,
  })

  const flightKey = `${candidate.filename.toLowerCase()}::${params.onlyIfWarmCache ? 'warm' : params.skipExplicitCache ? 'file' : 'full'}`
  const existingFlight = inFlightContexts.get(flightKey)
  if (existingFlight) {
    return existingFlight
  }

  const run = (async (): Promise<ChapterPdfContextResult> => {
    const admin = createAdminClient()
    const now = Date.now()
    const canonicalPdfKey = `pdf__${candidate.filename.toLowerCase().replace(/[^a-z0-9.]/g, '_')}`

    const { data: rows } = await admin
      .from('cbse_chapter_pdf_registry')
      .select('*')
      .or(`chapter_key.eq.${candidate.chapterKey},chapter_key.eq.${canonicalPdfKey},local_pdf_path.ilike.%${candidate.filename}%`)
      .order('updated_at', { ascending: false })
      .limit(1)

    const existing = Array.isArray(rows) && rows.length > 0 ? rows[0] : null
    const dbKey = existing?.chapter_key || canonicalPdfKey

    let fileUri: string | null = existing?.file_uri || null
    let geminiFileName: string | null = existing?.gemini_file_name || null
    let uploadedAtMs = existing?.uploaded_at ? new Date(existing.uploaded_at).getTime() : 0
    let cacheName: string | null = existing?.cache_name || null
    let cacheExpiresMs = existing?.cache_expires_at
      ? new Date(existing.cache_expires_at).getTime()
      : 0
    let tokenCount: number | null = existing?.token_count ?? null

    const fileFresh = Boolean(fileUri && uploadedAtMs && now - uploadedAtMs < FILES_API_REFRESH_MS)
    const cacheFresh = Boolean(cacheName && cacheExpiresMs && cacheExpiresMs - now > CACHE_BUFFER_MS)

    if (fileFresh && (cacheFresh || params.skipExplicitCache)) {
      // Proactively slide TTL forward when < 30 minutes remain so active study groups stay warm
      if (cacheFresh && cacheName && cacheExpiresMs - now < CACHE_RENEW_THRESHOLD_MS) {
        const nextExpireIso = new Date(now + CACHE_TTL_SECONDS * 1000).toISOString()
        void params.ai.caches
          .update({ name: cacheName, config: { ttl: `${CACHE_TTL_SECONDS}s` } })
          .then(async () => {
            await admin
              .from('cbse_chapter_pdf_registry')
              .update({ cache_expires_at: nextExpireIso, updated_at: new Date().toISOString() })
              .eq('chapter_key', dbKey)
          })
          .catch(() => {})
      }
      return {
        chapterKey: dbKey,
        filename: candidate.filename,
        fileUri,
        cacheName,
        cacheHit: true,
        tokenCount,
        candidate,
      }
    }

    if (params.onlyIfWarmCache && !fileFresh) {
      return {
        chapterKey: dbKey,
        filename: candidate.filename,
        fileUri: null,
        cacheName: null,
        cacheHit: false,
        tokenCount,
        candidate,
      }
    }

    if (!fileFresh) {
      const pdfBuf = await loadChapterPdfBuffer(candidate)
      if (!pdfBuf) {
        return {
          chapterKey: dbKey,
          filename: candidate.filename,
          fileUri: null,
          cacheName: null,
          cacheHit: false,
          tokenCount,
          candidate,
        }
      }

      const blob = new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' })
      const uploaded = await params.ai.files.upload({
        file: blob,
        config: {
          mimeType: 'application/pdf',
          displayName: `${candidate.classLevel} ${candidate.subject} - ${candidate.chapterTitle}`.slice(0, 120),
        },
      })

      fileUri = uploaded.uri || null
      geminiFileName = uploaded.name || null
      uploadedAtMs = Date.now()

      if (geminiFileName) {
        for (let i = 0; i < 8; i++) {
          const info = await params.ai.files.get({ name: geminiFileName }).catch(() => null)
          if (!info || info.state !== 'PROCESSING') {
            if (info?.uri) fileUri = info.uri
            break
          }
          await sleep(1000)
        }
      }

      cacheName = null
      cacheExpiresMs = 0
    }

    const cacheBlocked =
      typeof gCache.__anaxlyExplicitCacheBlockedUntil === 'number' &&
      gCache.__anaxlyExplicitCacheBlockedUntil > Date.now()

    if (fileUri && !cacheFresh && !params.skipExplicitCache && !cacheBlocked) {
      try {
        const pdfPart = createPartFromUri(fileUri, 'application/pdf')
        if (tokenCount == null) {
          const counted = await params.ai.models.countTokens({
            model: CONTEXT_CACHE_MODEL,
            contents: [pdfPart, { text: SHARED_NCERT_CACHE_SYSTEM_INSTRUCTION }],
          })
          tokenCount = counted.totalTokens ?? null
        }

        if (tokenCount && tokenCount >= MIN_CONTEXT_CACHE_TOKENS) {
          const createdCache = await params.ai.caches.create({
            model: CONTEXT_CACHE_MODEL,
            config: {
              contents: [pdfPart],
              systemInstruction: SHARED_NCERT_CACHE_SYSTEM_INSTRUCTION,
              ttl: `${CACHE_TTL_SECONDS}s`,
              displayName: `ncert-${candidate.filename}`.slice(0, 120),
            },
          })
          if (createdCache?.name) {
            cacheName = createdCache.name
            cacheExpiresMs = Date.now() + Math.max(60_000, (CACHE_TTL_SECONDS - 120) * 1000)
            console.log(
              `[NcertPdfCache] Created Gemini Context Cache ${cacheName} for ${candidate.filename} (${tokenCount} tokens, TTL=${CACHE_TTL_SECONDS}s)`
            )
          }
        }
      } catch (cacheErr: any) {
        const msg = String(cacheErr?.message || cacheErr || '')
        if (msg.includes('FreeTier') || msg.includes('limit=0')) {
          gCache.__anaxlyExplicitCacheBlockedUntil = Date.now() + 10 * 60 * 1000
          console.warn(
            `[NcertPdfCache] Explicit Context Cache quota unavailable (limit=0 on ${CONTEXT_CACHE_MODEL}); using Files API fileUri for 10m.`
          )
        } else {
          console.warn(`[NcertPdfCache] Context Cache skipped for ${candidate.filename}:`, msg.slice(0, 220))
        }
      }
    }

    await admin.from('cbse_chapter_pdf_registry').upsert(
      {
        chapter_key: dbKey,
        class_level: candidate.classLevel,
        subject: candidate.subject,
        chapter_title: candidate.chapterTitle,
        local_pdf_path: candidate.publicRelPath || candidate.filename,
        file_uri: fileUri,
        gemini_file_name: geminiFileName,
        uploaded_at: uploadedAtMs ? new Date(uploadedAtMs).toISOString() : null,
        cache_name: cacheName,
        cache_expires_at: cacheExpiresMs ? new Date(cacheExpiresMs).toISOString() : null,
        token_count: tokenCount,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'chapter_key' }
    )

    return {
      chapterKey: dbKey,
      filename: candidate.filename,
      fileUri,
      cacheName,
      cacheHit: Boolean(cacheName || fileFresh),
      tokenCount,
      candidate,
    }
  })()

  inFlightContexts.set(flightKey, run)
  try {
    return await run
  } finally {
    inFlightContexts.delete(flightKey)
  }
}

async function invalidateStalePdfCache(chapterKey: string) {
  try {
    const admin = createAdminClient()
    await admin
      .from('cbse_chapter_pdf_registry')
      .update({ cache_name: null, cache_expires_at: null, updated_at: new Date().toISOString() })
      .eq('chapter_key', chapterKey)
  } catch {}
}

/**
 * Calls Gemini generateContent using the shared chapter PDF Context Cache when available,
 * transparently recovering from expired cache handles and falling back to fileUri or resilient cascade.
 */
export async function generateWithCachedChapterPdf(params: {
  ai: GoogleGenAI
  chapterRef: ChapterPdfReference
  prompt: string
  taskSystemInstruction?: string
  config?: {
    responseMimeType?: string
    responseSchema?: any
    temperature?: number
    maxOutputTokens?: number
    thinkingConfig?: { thinkingBudget?: number }
  }
  preferredFallbackModels?: string[]
  timeoutMs?: number
  label?: string
  onlyIfWarmCache?: boolean
  preResolvedCtx?: ChapterPdfContextResult | null
  extraPdfParts?: any[]
}): Promise<{
  text: string
  modelUsed: string
  cacheHit: boolean
  cacheName: string | null
  fileUri: string | null
  cachedTokens: number
  promptTokens: number
}> {
  const ctx =
    params.preResolvedCtx ||
    (await getOrCreateChapterPdfContext({
      ai: params.ai,
      chapterRef: params.chapterRef,
      onlyIfWarmCache: params.onlyIfWarmCache,
    }).catch(() => null))

  const taskPrompt = params.taskSystemInstruction
    ? `${params.taskSystemInstruction}\n\n${params.prompt}`
    : params.prompt

  // 1. Primary path: Explicit Gemini Context Cache (exact pinned model, no separate systemInstruction)
  const extraParts = Array.isArray(params.extraPdfParts) ? params.extraPdfParts.filter(Boolean) : []
  if (ctx?.cacheName) {
    try {
      const cacheContents = extraParts.length > 0 ? [...extraParts, { text: taskPrompt }] : taskPrompt
      const execCached = () =>
        params.ai.models.generateContent({
          model: CONTEXT_CACHE_MODEL,
          contents: cacheContents,
          config: {
            cachedContent: ctx.cacheName!,
            ...(params.config?.responseMimeType ? { responseMimeType: params.config.responseMimeType } : {}),
            ...(params.config?.responseSchema ? { responseSchema: params.config.responseSchema } : {}),
            ...(typeof params.config?.temperature === 'number' ? { temperature: params.config.temperature } : {}),
            ...(typeof params.config?.maxOutputTokens === 'number'
              ? { maxOutputTokens: params.config.maxOutputTokens }
              : {}),
          },
        })

      const resp =
        params.timeoutMs && params.timeoutMs > 0
          ? await Promise.race([
              execCached(),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error(`Cached generation timeout (${params.timeoutMs}ms)`)), params.timeoutMs)
              ),
            ])
          : await execCached()

      const cachedTokens = Number(resp.usageMetadata?.cachedContentTokenCount || 0)
      const promptTokens = Number(resp.usageMetadata?.promptTokenCount || 0)
      const outText = resp.text?.trim() || ''
      if (outText) {
        if (cachedTokens > 0) {
          console.log(
            `[NcertPdfCache] HIT (${params.label || 'query'}): ${cachedTokens}/${promptTokens} cached input tokens on ${ctx.filename}`
          )
        }
        return {
          text: outText,
          modelUsed: CONTEXT_CACHE_MODEL,
          cacheHit: true,
          cacheName: ctx.cacheName,
          fileUri: ctx.fileUri,
          cachedTokens,
          promptTokens,
        }
      }
    } catch (err) {
      if (isCacheInvalidError(err)) {
        await invalidateStalePdfCache(ctx.chapterKey)
      }
      console.warn(`[NcertPdfCache] Explicit cached call fallback (${params.label || 'query'}):`, err)
    }
  }

  // 2. Resilient fallback using Gemini Files API PDF part (benefits from implicit prefix caching) or text prompt
  const contents: any[] = [
    ...(ctx?.fileUri ? [createPartFromUri(ctx.fileUri, 'application/pdf')] : []),
    ...extraParts,
    { text: params.prompt },
  ]

  const fallbackConfig: any = {
    ...(params.taskSystemInstruction ? { systemInstruction: params.taskSystemInstruction } : {}),
    ...(params.config || {}),
  }

  const res = await resilientGenerateContent(params.ai, {
    contents,
    preferredModels: params.preferredFallbackModels || [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
    ],
    maxRounds: 2,
    timeoutMs: params.timeoutMs ?? 36000,
    label: params.label || 'NcertPdfFallback',
    config: fallbackConfig,
  })

  return {
    text: res.text,
    modelUsed: res.modelUsed,
    cacheHit: Boolean(ctx?.fileUri && ctx.cacheHit),
    cacheName: ctx?.cacheName || null,
    fileUri: ctx?.fileUri || null,
    cachedTokens: 0,
    promptTokens: 0,
  }
}
