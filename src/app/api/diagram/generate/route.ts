import { NextResponse } from 'next/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkAndRecordPayloadAbuse } from '@/lib/abuseAndSessionLimits'
import { generateOrRefineDiagramWithTier2 } from '@/services/tier2DiagramRefiner'
import {
  findMatchingSvgInVectorDb,
  isUuid,
  normalizeClassLevel,
  normalizeSubject,
  saveGeneratedSvgToVectorDb,
  validateAndSanitizeSvg,
  type SvgSituationInput,
} from '@/services/svgVectorCache'
import { createAdminClient } from '@/utils/supabase/admin'
import { createClient } from '@/utils/supabase/server'
import { isRequestAuthorizedAdmin } from '@/lib/adminAuth'
import { getCachedSyllabusModule, invalidateModuleCache } from '@/lib/cache/dataCache'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// In-memory LRU cache and concurrent single-flight dedupe for generated SVGs
const svgCache = new Map<
  string,
  {
    svg: string
    title: string
    concept_title?: string
    diagram_title?: string
    caption: string
    why_needed: string
    what_to_explain: string
    what_to_make?: string
    visual_type?: string
    interactive_math_formula?: string
    refined_by_tier2: boolean
    tier2_refined_at?: string
    timestamp: number
    modelUsed?: string
    vectorId?: string
  }
>()
const inFlightGenerations = new Map<string, Promise<any>>()

export async function POST(req: Request) {
  try {
    const isAdmin = await isRequestAuthorizedAdmin(req)
    let authedUserId: string | null = null
    if (!isAdmin) {
      const supabase = await createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
      authedUserId = user.id
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'diagram_generate',
      userId: authedUserId,
      ipLimit: isAdmin ? 120 : 40,
      userLimit: isAdmin ? undefined : 20,
      windowSeconds: 60,
      errorMessage: 'Too many diagram requests. Please wait a moment.',
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    if (authedUserId && !isAdmin) {
      const abuseGuard = await checkAndRecordPayloadAbuse({
        userId: authedUserId,
        text: [body?.title, body?.prompt, body?.questionContext, body?.whatToMake, body?.refinementPrompt]
          .filter(Boolean)
          .join('\n'),
        source: 'diagram-generate',
        moduleId: typeof body?.moduleId === 'string' ? body.moduleId : null,
      })
      if (!abuseGuard.allowed) {
        return NextResponse.json({ error: abuseGuard.message, code: abuseGuard.reason }, { status: abuseGuard.status })
      }
    }
    let {
      title: rawTitle = '',
      domain = '',
      subject = '',
      classLevel = '',
      topic = '',
      moduleName = '',
      questionContext = '',
      classElapsedSeconds = 0,
      context = '',
      prompt = '',
      existingSvg = '',
      refinementPrompt = '',
      whyNeeded = '',
      whatToExplain = '',
      whatToMake = '',
      visualType = '',
      animationType = 'moving_points_and_pulsing_glow',
      interactiveMathFormula = '',
      moduleId,
      conceptIndex,
      conceptTitle = '',
      isLiveClass = false,
      source = '',
    } = body

    if (!rawTitle && !context && !prompt && !conceptTitle && !whatToMake) {
      return NextResponse.json({ error: 'Diagram title or context is required' }, { status: 400 })
    }

    // Dynamically resolve module metadata from cached syllabus module when UUID is valid
    if (isUuid(moduleId) && (!classLevel || !subject || !moduleName || !topic)) {
      try {
        const adminSupabase = createAdminClient()
        const modInfo = await getCachedSyllabusModule(adminSupabase, moduleId)

        if (modInfo) {
          const curr = Array.isArray(modInfo.curriculums) ? modInfo.curriculums[0] : modInfo.curriculums
          if (!classLevel) {
            classLevel = modInfo.class_level || curr?.class_level || ''
          }
          if (!subject) {
            subject = curr?.category || ''
          }
          if (!moduleName) {
            moduleName = modInfo.title || ''
          }
          if (!topic) {
            topic = curr?.title || modInfo.title || ''
          }
        }
      } catch (e) {
        console.warn('[Diagram Generate API] Warning resolving module metadata:', e)
      }
    }

    const title = (rawTitle && rawTitle !== 'Scientific Diagram' && rawTitle !== 'Educational Diagram')
      ? rawTitle
      : (conceptTitle || rawTitle || 'Scientific Diagram')

    const cTitle = String(conceptTitle || title).trim()
    const effectiveWhat = String(whatToMake || context || prompt || title).trim()
    const effectiveQuestion = String(questionContext || '').trim()
    const normClass = normalizeClassLevel(classLevel)
    const normSubj = normalizeSubject(subject || domain)

    const situationInput: SvgSituationInput = {
      moduleId: isUuid(moduleId) ? moduleId : null,
      moduleName: String(moduleName || '').trim(),
      classLevel: normClass,
      subject: normSubj,
      topic: String(topic || '').trim(),
      conceptName: cTitle,
      conceptIndex: typeof conceptIndex === 'number' ? conceptIndex : null,
      title,
      whatIsShown: effectiveWhat,
      triggerQuestion: effectiveQuestion,
      whatToExplain: String(whatToExplain || '').trim(),
      classElapsedSeconds: typeof classElapsedSeconds === 'number' ? classElapsedSeconds : 0,
    }

    const isLive = Boolean(isLiveClass || source === 'live_classroom')
    const memKey = `${cTitle.toLowerCase()}|${title.toLowerCase()}|${effectiveWhat.toLowerCase().slice(0, 140)}|${effectiveQuestion.toLowerCase().slice(0, 100)}|${normSubj.toLowerCase()}|${normClass.toLowerCase()}|${Boolean(existingSvg)}`
    const cached = svgCache.get(memKey)

    let result: any = null
    let cacheHit = false
    let cacheSource: string = 'generated'
    let vectorSimilarity: number | undefined
    let vectorId: string | undefined

    if (!existingSvg && cached && Date.now() - cached.timestamp < 1000 * 60 * 60) {
      result = cached
      cacheHit = true
      cacheSource = 'memory'
      vectorId = cached.vectorId
    } else if (!existingSvg) {
      // Single-flight deduplication so parallel identical tool calls never double-generate
      let pending = inFlightGenerations.get(memKey)
      if (!pending) {
        pending = (async () => {
          // 1. Check Supabase pgvector exact-situation cache first
          const vectorMatch = await findMatchingSvgInVectorDb(situationInput)
          if (vectorMatch.hit && vectorMatch.row) {
            return {
              svg: vectorMatch.row.svg_markup,
              title: vectorMatch.row.diagram_title || title,
              concept_title: vectorMatch.row.concept_name || cTitle,
              diagram_title: vectorMatch.row.diagram_title || title,
              caption: vectorMatch.row.what_to_explain || vectorMatch.row.diagram_title || title,
              why_needed: whyNeeded || `Pedagogical visual grounding for ${cTitle}.`,
              what_to_explain: vectorMatch.row.what_to_explain || whatToExplain || '',
              what_to_make: vectorMatch.row.what_is_shown || effectiveWhat,
              visual_type: visualType || 'diagram',
              interactive_math_formula: interactiveMathFormula || '',
              refined_by_tier2: true,
              tier2_refined_at: new Date().toISOString(),
              modelUsed: vectorMatch.row.model_used || 'pgvector-cache',
              cacheHit: true,
              cacheSource: vectorMatch.matchType || 'vector',
              similarity: vectorMatch.similarity,
              vectorId: vectorMatch.row.id,
            }
          }

          // 2. Cache miss -> Generate highest-quality realistic SVG with Gemini
          const generated = await generateOrRefineDiagramWithTier2({
            title,
            domain,
            subject: normSubj || subject,
            classLevel: normClass || classLevel,
            topic: situationInput.topic || '',
            context: context || prompt || title,
            triggerQuestion: effectiveQuestion,
            existingSvg,
            refinementPrompt,
            whyNeeded,
            whatToExplain,
            whatToMake: effectiveWhat,
            visualType,
            animationType,
            interactiveMathFormula,
            isLiveClass: isLive,
            source: isLive ? 'live_classroom' : source,
          })

          const sanitized = validateAndSanitizeSvg(generated.svg)
          const cleanSvg = sanitized.valid ? sanitized.cleanSvg : generated.svg

          // 3. Persist new SVG into pgvector cache (reusing query embedding from lookup!)
          let savedId: string | undefined
          if (sanitized.valid) {
            const saved = await saveGeneratedSvgToVectorDb({
              input: situationInput,
              svgMarkup: cleanSvg,
              modelUsed: generated.modelUsed,
              embedding: vectorMatch.embedding,
              canonicalHash: vectorMatch.canonicalHash,
              queryTokens: vectorMatch.queryTokens,
            })
            savedId = saved.id
          }

          return {
            ...generated,
            svg: cleanSvg,
            cacheHit: false,
            cacheSource: 'generated',
            vectorId: savedId,
          }
        })()
        inFlightGenerations.set(memKey, pending)
        pending.finally(() => inFlightGenerations.delete(memKey))
      }

      result = await pending
      cacheHit = Boolean(result.cacheHit)
      cacheSource = result.cacheSource || 'generated'
      vectorSimilarity = result.similarity
      vectorId = result.vectorId

      svgCache.set(memKey, {
        svg: result.svg,
        title: result.title || title,
        concept_title: result.concept_title || cTitle,
        diagram_title: result.diagram_title || result.title || title,
        caption: result.caption || result.title || title,
        why_needed: result.why_needed || whyNeeded || '',
        what_to_explain: result.what_to_explain || whatToExplain || '',
        what_to_make: result.what_to_make || effectiveWhat,
        visual_type: result.visual_type || visualType || 'diagram',
        interactive_math_formula: result.interactive_math_formula || interactiveMathFormula || '',
        refined_by_tier2: true,
        tier2_refined_at: result.tier2_refined_at,
        timestamp: Date.now(),
        modelUsed: result.modelUsed,
        vectorId,
      })
      if (svgCache.size > 100) {
        const oldestKey = svgCache.keys().next().value
        if (oldestKey) svgCache.delete(oldestKey)
      }
    } else {
      result = await generateOrRefineDiagramWithTier2({
        title,
        domain,
        subject: normSubj || subject,
        classLevel: normClass || classLevel,
        topic: situationInput.topic || '',
        context: context || prompt || title,
        triggerQuestion: effectiveQuestion,
        existingSvg,
        refinementPrompt,
        whyNeeded,
        whatToExplain,
        whatToMake: effectiveWhat,
        visualType,
        animationType,
        interactiveMathFormula,
        isLiveClass: isLive,
        source: isLive ? 'live_classroom' : source,
      })

      const sanitizedRefined = validateAndSanitizeSvg(result.svg)
      if (sanitizedRefined.valid) {
        result = { ...result, svg: sanitizedRefined.cleanSvg }
        const saved = await saveGeneratedSvgToVectorDb({
          input: situationInput,
          svgMarkup: sanitizedRefined.cleanSvg,
          modelUsed: result.modelUsed,
        })
        vectorId = saved.id
        cacheSource = 'generated'
      }
    }

    const dTitle = result.title || title
    const refinedAt = result.tier2_refined_at || new Date().toISOString()

    const fullVisualDetail = {
      concept_title: cTitle,
      diagram_title: dTitle,
      svg: result.svg,
      diagram_svg: result.svg,
      what_to_make: result.what_to_make || effectiveWhat || '',
      what_to_explain: result.what_to_explain || whatToExplain || '',
      why_needed: result.why_needed || whyNeeded || `Pedagogical visual grounding for ${cTitle}.`,
      visual_type: result.visual_type || visualType || 'diagram',
      interactive_math_formula: result.interactive_math_formula || interactiveMathFormula || '',
      refined_by_tier2: true,
      tier2_refined_at: refinedAt,
    }

    // Persist into syllabus_modules when moduleId is a valid UUID
    if (isUuid(moduleId)) {
      try {
        const adminSupabase = createAdminClient()
        const { data: mod, error: fetchErr } = await adminSupabase
          .from('syllabus_modules')
          .select('id, visual_lesson_plan')
          .eq('id', moduleId)
          .single()

        if (mod && !fetchErr) {
          let vPlan: any = mod.visual_lesson_plan
          if (typeof vPlan === 'string') {
            try {
              vPlan = JSON.parse(vPlan)
            } catch {
              vPlan = {}
            }
          }
          if (!vPlan || typeof vPlan !== 'object') {
            vPlan = {}
          }
          const conceptVisuals: any[] = Array.isArray(vPlan.concept_visuals) ? [...vPlan.concept_visuals] : []

          const numConceptIndex = typeof conceptIndex === 'number'
            ? conceptIndex
            : (typeof conceptIndex === 'string' && !isNaN(parseInt(conceptIndex, 10))
              ? parseInt(conceptIndex, 10)
              : undefined)

          if (typeof numConceptIndex === 'number' && numConceptIndex >= 0) {
            const conceptIndex = numConceptIndex
            while (conceptVisuals.length <= conceptIndex) {
              conceptVisuals.push({})
            }
            conceptVisuals[conceptIndex] = {
              ...(conceptVisuals[conceptIndex] || {}),
              ...fullVisualDetail,
            }
          } else {
            const matchIdx = conceptVisuals.findIndex((cv: any) => {
              const cvConcept = (cv.concept_title || '').toLowerCase().trim()
              const cvDiagram = (cv.diagram_title || '').toLowerCase().trim()
              const qC = cTitle.toLowerCase().trim()
              const qD = dTitle.toLowerCase().trim()
              return (
                (cvConcept && (cvConcept === qC || cvConcept.includes(qC) || qC.includes(cvConcept))) ||
                (cvDiagram && (cvDiagram === qD || cvDiagram.includes(qD) || qD.includes(cvDiagram)))
              )
            })

            if (matchIdx !== -1) {
              conceptVisuals[matchIdx] = {
                ...conceptVisuals[matchIdx],
                ...fullVisualDetail,
              }
            } else {
              conceptVisuals.push(fullVisualDetail)
            }
          }

          if (!vPlan.diagram_svg || conceptIndex === 0) {
            vPlan.diagram_svg = result.svg
          }
          vPlan.concept_visuals = conceptVisuals
          vPlan.refined_by_tier2 = true
          vPlan.tier2_refined_at = refinedAt

          const { error: updateErr } = await adminSupabase
            .from('syllabus_modules')
            .update({ visual_lesson_plan: vPlan })
            .eq('id', moduleId)

          if (updateErr) {
            console.warn('[Diagram Generate API] Supabase update warning:', updateErr.message)
          } else {
            invalidateModuleCache(moduleId)
          }
        }
      } catch (persistErr) {
        console.warn('[Diagram Generate API] Error persisting visual into database:', persistErr)
      }
    }

    const payload = {
      title: dTitle,
      concept_title: cTitle,
      diagram_title: dTitle,
      svg: result.svg,
      diagram_svg: result.svg,
      caption: result.caption,
      why_needed: fullVisualDetail.why_needed,
      what_to_explain: fullVisualDetail.what_to_explain,
      what_to_make: fullVisualDetail.what_to_make,
      visual_type: fullVisualDetail.visual_type,
      interactive_math_formula: fullVisualDetail.interactive_math_formula,
      refined_by_tier2: true,
      tier2_refined_at: refinedAt,
      timestamp: Date.now(),
      modelUsed: result.modelUsed,
      cacheHit,
      cacheSource,
      similarity: vectorSimilarity,
      vectorId,
      moduleId,
      conceptIndex,
    }

    return NextResponse.json(payload)
  } catch (err: any) {
    console.error('[Diagram Generate API] Error generating SVG:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to generate scientific SVG diagram.' },
      { status: 500 }
    )
  }
}
