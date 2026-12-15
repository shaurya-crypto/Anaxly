import fs from 'node:fs'
import path from 'node:path'
import { GoogleGenAI, Type } from '@google/genai'

function loadEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) return
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

loadEnvLocal(path.resolve(process.cwd(), '.env.local'))

const apiKey = process.env.GEMINI_API_KEY
if (!apiKey) {
  console.error('Missing GEMINI_API_KEY in .env.local')
  process.exit(1)
}

const ai = new GoogleGenAI({ apiKey })

// Class 11 CBSE 2026-27 Statistics chapters are numbered 1..8 (Part A) followed by Microeconomics 9..13 (Part B).
const UNICODE_EXP_MAP = {
  '-1': '⁻¹',
  '-2': '⁻²',
  '-3': '⁻³',
  '-4': '⁻⁴',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  n: 'ⁿ',
  k: 'ᵏ',
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  x: 'ˣ',
  r: 'ʳ',
}

function cleanUnicodeMath(val) {
  if (typeof val === 'string') {
    return val
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\^(\-[1-4]|[0-9nkabcxr])\b/g, (_, exp) => UNICODE_EXP_MAP[exp] || `^${exp}`)
  }
  if (Array.isArray(val)) return val.map(cleanUnicodeMath)
  if (val && typeof val === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(val)) {
      if (k === 'mafs_graph_config' || k === 'interactive_math_formula') {
        out[k] = v // Keep exact math expressions in Mafs formulas
      } else {
        out[k] = cleanUnicodeMath(v)
      }
    }
    return out
  }
  return val
}

function sanitizeMermaidBlock(code) {
  if (!code || typeof code !== 'string') return ''
  let trimmed = code.replace(/^```mermaid\s*/i, '').replace(/```\s*$/, '').trim()
  if (!trimmed) return ''

  // Ensure node brackets inside flowchart TD / flowchart LR use safe double quotes when containing special chars
  if (/^flowchart\s+(TD|TB|LR|RL|BT)/i.test(trimmed)) {
    trimmed = trimmed
      .replace(/([A-Za-z0-9_]+)\(\(([^"()]+)\)\)/g, (_, id, label) => {
        const safe = label.replace(/"/g, "'").trim()
        return `${id}(("${safe}"))`
      })
      .replace(/([A-Za-z0-9_]+)\[([^"\[\]]+)\]/g, (_, id, label) => {
        const safe = label.replace(/"/g, "'").trim()
        return `${id}["${safe}"]`
      })
      .replace(/([A-Za-z0-9_]+)\{([^"{}]+)\}/g, (_, id, label) => {
        const safe = label.replace(/"/g, "'").trim()
        return `${id}{"${safe}"}`
      })
      .replace(/([A-Za-z0-9_]+)\(([^"()\n]+)\)(?!\))/g, (_, id, label) => {
        const safe = label.replace(/"/g, "'").trim()
        return `${id}("${safe}")`
      })
  }
  return trimmed
}

function isSubstantiveMafsConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return false
  const hasArrayData = (arr) => Array.isArray(arr) && arr.length > 0
  return (
    hasArrayData(cfg.formulas) ||
    hasArrayData(cfg.points) ||
    hasArrayData(cfg.segments) ||
    hasArrayData(cfg.vectors) ||
    hasArrayData(cfg.bars) ||
    hasArrayData(cfg.circles) ||
    hasArrayData(cfg.polygons)
  )
}

function splitSummaryString(s) {
  if (Array.isArray(s)) return s.map((x) => String(x || '').trim()).filter(Boolean)
  if (typeof s !== 'string' || !s.trim()) return []
  const sentences = s
    .replace(/\r?\n+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9₹])/)
    .map((x) => x.trim())
    .filter(Boolean)
  return sentences.slice(0, 8)
}

function walkJsonFiles(dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkJsonFiles(full))
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.json') &&
      !/all_chapters|all_\d+_chapters|Complete_CrashCourse|combined/i.test(entry.name)
    ) {
      out.push(full)
    }
  }
  return out.sort()
}

function findMatchedConceptVisual(existingVisuals, conceptTitle) {
  if (!Array.isArray(existingVisuals)) return null
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const tNorm = norm(conceptTitle)
  return (
    existingVisuals.find((cv) => norm(cv?.concept_title) === tNorm) ||
    existingVisuals.find((cv) => {
      const cNorm = norm(cv?.concept_title)
      return cNorm && tNorm && (cNorm.includes(tNorm) || tNorm.includes(cNorm))
    }) ||
    null
  )
}

function moduleNeedsUpgrade(ch, mod, options = {}) {
  if (options.forceVisuals) return true
  if (!ch.crash_course_meta?.chapter_mermaid_overview) return true
  if (!mod.easy_intuition?.everyday_hook || !mod.easy_intuition?.simple_rule_of_thumb) return true
  const kcs = Array.isArray(mod.key_concepts) ? mod.key_concepts : []
  const cvs = Array.isArray(mod.concept_visuals) ? mod.concept_visuals : []
  if (cvs.length < kcs.length) return true
  for (const kc of kcs) {
    const cv = findMatchedConceptVisual(cvs, kc)
    if (!cv || !cv.what_to_explain || !cv.easy_analogy || !cv.preferred_tool) return true
    if (cv.preferred_tool === 'search_and_show_image' || cv.diagram_type === 'search_and_show_image') return true
  }
  return false
}

const CHAPTER_UPGRADE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapter_mermaid_overview: { type: Type.STRING },
    modules: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          order_index: { type: Type.INTEGER },
          easy_intuition: {
            type: Type.OBJECT,
            properties: {
              everyday_hook: { type: Type.STRING },
              simple_rule_of_thumb: { type: Type.STRING },
              board_flow: { type: Type.STRING },
            },
            required: ['everyday_hook', 'simple_rule_of_thumb', 'board_flow'],
          },
          concept_visuals: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                concept_title: { type: Type.STRING },
                diagram_title: { type: Type.STRING },
                preferred_tool: {
                  type: Type.STRING,
                  enum: [
                    'draw_flowchart',
                    'draw_table',
                    'plot_mathematical_graph',
                    'draw_shape',
                    'render_svg_diagram',
                  ],
                },
                diagram_type: { type: Type.STRING },
                mermaid_kind: { type: Type.STRING },
                what_to_make: { type: Type.STRING },
                what_to_explain: { type: Type.STRING },
                timing_and_cue: { type: Type.STRING },
                easy_analogy: { type: Type.STRING },
                search_image_query: { type: Type.STRING },
                search_video_query: { type: Type.STRING },
                interactive_math_formula: { type: Type.STRING },
                mafs_graph_config: {
                  type: Type.OBJECT,
                  properties: {
                    domain: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                    range: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                    formulas: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          expr: { type: Type.STRING },
                          label: { type: Type.STRING },
                          color: { type: Type.STRING },
                        },
                      },
                    },
                    points: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          label: { type: Type.STRING },
                        },
                      },
                    },
                    segments: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          from: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                          to: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                          label: { type: Type.STRING },
                        },
                      },
                    },
                    bars: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          value: { type: Type.NUMBER },
                        },
                      },
                    },
                  },
                },
              },
              required: [
                'concept_title',
                'diagram_title',
                'preferred_tool',
                'diagram_type',
                'what_to_make',
                'what_to_explain',
                'timing_and_cue',
                'easy_analogy',
              ],
            },
          },
        },
        required: ['order_index', 'easy_intuition', 'concept_visuals'],
      },
    },
  },
  required: ['chapter_mermaid_overview', 'modules'],
}

let modelTurnIdx = 0

async function generateUpgradeWithRetry(ch) {
  const summaryBullets = splitSummaryString(ch.crash_course_meta?.summary_60s).slice(0, 4)
  const payload = {
    class_level: ch.class_level,
    subject: ch.subject,
    chapter_number: ch.chapter_number,
    chapter_title: ch.chapter_title,
    summary_highlights: summaryBullets,
    modules: (ch.modules || []).map((m) => ({
      order_index: m.order_index,
      title: m.title,
      description: m.description,
      key_concepts: m.key_concepts || [],
      subtopics: (m.subtopics || []).slice(0, 6),
      existing_visuals: (m.concept_visuals || []).map((cv) => ({
        concept_title: cv.concept_title,
        preferred_tool: cv.preferred_tool,
        diagram_title: cv.diagram_title,
        what_to_make: cv.what_to_make,
        has_mafs: isSubstantiveMafsConfig(cv.mafs_graph_config),
      })),
    })),
  }

  const prompt = `You are a master Indian CBSE Curriculum Visual Designer and Socratic Pedagogical Coach (Classes 9–12).
Upgrade this chapter so an AI live tutor teaches effortlessly with everyday Indian analogies AND crystal-clear chalkboard visuals for EVERY single key_concept.

STRICT RULES:
1. "chapter_mermaid_overview": Valid Mermaid v12 syntax ("mindmap" or "flowchart TD") mapping the entire chapter cleanly. In flowchart nodes ALWAYS double-quote labels: A["Label here"], NEVER unquoted parentheses or brackets inside labels. No raw "*" or "^" anywhere; use Unicode superscripts (², ³, ⁻¹, ⁿ, ×, ÷, →).
2. For EVERY module in payload.modules (keep exact order_index):
   - "easy_intuition":
     * "everyday_hook": 2 crisp sentences using a relatable daily-life Indian analogy (e.g. kirana ledger, cricket run-rate, UPI wallet, metro map, pressure cooker, chai cup) that makes a struggling student immediately say "Oh, that's why!".
     * "simple_rule_of_thumb": 1 memorable single-line takeaway.
     * "board_flow": Exact 3-step live chalkboard order ("Step 1 Visual -> Step 2 Core Rule -> Step 3 Example Check").
   - "concept_visuals": Produce ONE entry for EVERY item in module.key_concepts, matching its exact string in "concept_title"!
     * Choose the BEST "preferred_tool" for that concept:
       - Maths functions/coordinate/calculus/conics/statistics/economics curves (Demand/Supply/IC/MPC/AD-AS/Phillips)/kinematics s-t, v-t, P-V -> "plot_mathematical_graph" (MUST supply valid non-empty "mafs_graph_config" with domain, range, and formulas/points/segments/bars! Use pure JS math expressions like "x*x - 4", "2*x + 1" in formulas[].expr).
       - Classification trees, decision rules, mechanisms, cycles, accounting/commerce workflows, proof steps -> "draw_flowchart" choosing the BEST diagram across ALL Mermaid v11 types (NEVER use "flowchart TD" for everything!): pick from "mindmap", "stateDiagram-v2", "sequenceDiagram", "timeline", "erDiagram", "classDiagram", "quadrantChart", "pie", "xychart-beta", "sankey-beta", "block-beta", or "flowchart TD"/"flowchart LR", putting VALID Mermaid v11 code in "what_to_make" and matching "mermaid_kind" (always double-quoting labels containing spaces, units, or math).
       - Accounting T-accounts, Trial Balance, Journal entries, comparison differences (e.g., Proprietorship vs Company, Direct vs Indirect, Solids vs Liquids) -> "draw_table" ("what_to_make": exact column headers + 3–5 concrete sample rows).
       - Geometric figures/partitions -> "draw_shape".
       - Realistic physical apparatus, optics ray setups, galvanic cells, anatomical structures (chloroplast Z-scheme, nephron, synapse, heart), circular income flows -> "render_svg_diagram" ("what_to_make" MUST be a rich 25–45 word textbook illustration brief specifying spatial layout, 3D shading, colors, pointer callout labels, and exact values).
     * "what_to_explain": 1–2 short spoken sentences explaining what the tutor points to on this visual.
     * "timing_and_cue": e.g. "Step 1: Draw before equations to build intuition".
     * "easy_analogy": Short everyday analogy tied directly to this concept.

Chapter Input JSON:
${JSON.stringify(payload)}`

  const pool = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.5-flash']
  const startOffset = modelTurnIdx++ % pool.length
  let lastErr = null

  for (let round = 0; round < 4; round++) {
    for (let mIdx = 0; mIdx < pool.length; mIdx++) {
      const model = pool[(startOffset + mIdx) % pool.length]
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: CHAPTER_UPGRADE_SCHEMA,
            temperature: 0.25,
          },
        })
        const rawText = res.text || ''
        if (!rawText.trim()) throw new Error('Empty model response')
        return JSON.parse(rawText)
      } catch (err) {
        lastErr = err
        const msg = String(err?.message || err)
        const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
        if (isQuota) {
          // Try next model immediately on first round; sleep on later rounds
          if (round > 0) {
            const match = msg.match(/Please retry in\s+([\d.]+)s/i)
            const waitMs = match ? Math.min(45000, Math.ceil(Number(match[1]) * 1000) + 1500) : 16000
            await new Promise((r) => setTimeout(r, waitMs))
          }
        } else {
          await new Promise((r) => setTimeout(r, 1200))
        }
      }
    }
    await new Promise((r) => setTimeout(r, 5000 * (round + 1)))
  }
  throw lastErr || new Error('Generation failed')
}

async function processFile(filePath, options) {
  const filename = path.basename(filePath)
  const rawJson = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  const isWrapped = Array.isArray(rawJson.chapters)
  const chapters = isWrapped ? rawJson.chapters : rawJson.chapter_number ? [rawJson] : []

  let dirty = false
  const upgradedChapters = []

  for (const origCh of chapters) {
    let ch = cleanUnicodeMath(origCh)

    // 1.5 Fix malformed double-dot PDF filenames like "leac101..pdf"
    if (typeof ch.ncert_pdf_filename === 'string' && /\.{2,}pdf$/i.test(ch.ncert_pdf_filename)) {
      ch.ncert_pdf_filename = ch.ncert_pdf_filename.replace(/\.+pdf$/i, '.pdf')
      dirty = true
    }

    // 2. Normalize summary_60s to array
    if (ch.crash_course_meta && typeof ch.crash_course_meta.summary_60s === 'string') {
      ch.crash_course_meta.summary_60s = splitSummaryString(ch.crash_course_meta.summary_60s)
      dirty = true
    }

    // 3. Clean existing Mermaid & raw carets in modules
    for (const m of ch.modules || []) {
      if (Array.isArray(m.concept_visuals)) {
        for (const cv of m.concept_visuals) {
          if (cv.preferred_tool === 'search_and_show_image' || cv.diagram_type === 'search_and_show_image') {
            cv.preferred_tool = 'render_svg_diagram'
            cv.diagram_type = 'render_svg_diagram'
            dirty = true
          }
          if (cv.preferred_tool === 'draw_flowchart' && typeof cv.what_to_make === 'string') {
            const fixed = sanitizeMermaidBlock(cv.what_to_make)
            if (fixed !== cv.what_to_make) {
              cv.what_to_make = fixed
              dirty = true
            }
          }
        }
      }
    }

    const needsAi = (ch.modules || []).some((m) => moduleNeedsUpgrade(ch, m, options))
    if (needsAi && !options.skipAi) {
      const aiData = await generateUpgradeWithRetry(ch)
      if (!ch.crash_course_meta) ch.crash_course_meta = {}
      if (!ch.crash_course_meta.chapter_mermaid_overview && aiData.chapter_mermaid_overview) {
        ch.crash_course_meta.chapter_mermaid_overview = sanitizeMermaidBlock(aiData.chapter_mermaid_overview)
      }

      const aiModMap = new Map((aiData.modules || []).map((am) => [Number(am.order_index), am]))
      for (const m of ch.modules || []) {
        const aiMod = aiModMap.get(Number(m.order_index))
        if (!aiMod) continue

        if (!m.easy_intuition || !m.easy_intuition.everyday_hook) {
          m.easy_intuition = cleanUnicodeMath(aiMod.easy_intuition)
        }

        const existingVisuals = Array.isArray(m.concept_visuals) ? m.concept_visuals : []
        const aiVisuals = Array.isArray(aiMod.concept_visuals) ? aiMod.concept_visuals : []
        const keyConcepts = Array.isArray(m.key_concepts) ? m.key_concepts : []

        const mergedVisuals = []
        for (let i = 0; i < keyConcepts.length; i++) {
          const kc = keyConcepts[i]
          const existing = findMatchedConceptVisual(existingVisuals, kc)
          const generated = findMatchedConceptVisual(aiVisuals, kc) || aiVisuals[i] || null

          let chosen = existing && !options.forceVisuals ? { ...existing } : generated ? { ...generated } : existing ? { ...existing } : null
          if (!chosen) continue
          if (chosen.preferred_tool === 'search_and_show_image') {
            chosen.preferred_tool = generated?.preferred_tool || 'render_svg_diagram'
          }

          if (generated) {
            chosen.concept_title = kc
            if (!chosen.diagram_title) chosen.diagram_title = generated.diagram_title
            if (!chosen.what_to_explain) chosen.what_to_explain = generated.what_to_explain
            if (!chosen.timing_and_cue) chosen.timing_and_cue = generated.timing_and_cue
            if (!chosen.easy_analogy) chosen.easy_analogy = generated.easy_analogy
            if (!chosen.search_image_query) chosen.search_image_query = generated.search_image_query
            if (!chosen.search_video_query) chosen.search_video_query = generated.search_video_query

            if (chosen.preferred_tool === 'plot_mathematical_graph' && !isSubstantiveMafsConfig(chosen.mafs_graph_config)) {
              if (isSubstantiveMafsConfig(generated.mafs_graph_config)) {
                chosen.mafs_graph_config = generated.mafs_graph_config
              } else if (!chosen.interactive_math_formula) {
                chosen.preferred_tool = generated.preferred_tool === 'plot_mathematical_graph' ? 'draw_flowchart' : generated.preferred_tool
                chosen.diagram_type = chosen.preferred_tool
                if (chosen.preferred_tool === 'draw_flowchart' && generated.what_to_make) {
                  chosen.what_to_make = generated.what_to_make
                }
              }
            }
          }

          if (chosen.preferred_tool === 'draw_flowchart') {
            chosen.what_to_make = sanitizeMermaidBlock(chosen.what_to_make)
          }
          if (chosen.preferred_tool === 'plot_mathematical_graph' && !isSubstantiveMafsConfig(chosen.mafs_graph_config) && !chosen.interactive_math_formula) {
            chosen.preferred_tool = 'draw_flowchart'
            chosen.diagram_type = 'flowchart'
          }

          mergedVisuals.push(cleanUnicodeMath(chosen))
        }

        // Preserve any extra bespoke visuals beyond key_concepts
        for (const ex of existingVisuals) {
          const already = findMatchedConceptVisual(mergedVisuals, ex.concept_title)
          if (!already) mergedVisuals.push(cleanUnicodeMath(ex))
        }

        m.concept_visuals = mergedVisuals
      }
      dirty = true
    }

    upgradedChapters.push(ch)
  }

  if (dirty && !options.dryRun) {
    const outObj = isWrapped ? { ...rawJson, chapters: upgradedChapters } : upgradedChapters[0]
    fs.writeFileSync(filePath, JSON.stringify(outObj, null, 2) + '\n', 'utf8')
  }
  return { file: path.relative(process.cwd(), filePath), updated: dirty }
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const skipAi = args.includes('--skip-ai')
  const forceVisuals = args.includes('--force-visuals')
  const filterArg = args.find((a) => a.startsWith('--filter='))?.split('=')[1]
  const limitArg = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || '0')
  const concurrency = Math.max(1, Number(args.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || '3'))

  let files = walkJsonFiles(path.resolve(process.cwd(), 'public', 'crash_course'))
  if (filterArg) {
    files = files.filter((f) => f.toLowerCase().includes(filterArg.toLowerCase()))
  }
  if (limitArg > 0) {
    files = files.slice(0, limitArg)
  }

  console.log(`Processing ${files.length} crash course files (concurrency=${concurrency}, dryRun=${dryRun}, skipAi=${skipAi}, forceVisuals=${forceVisuals})...`)

  let idx = 0
  let updatedCount = 0
  let failed = []

  async function worker() {
    while (idx < files.length) {
      const myIdx = idx++
      const f = files[myIdx]
      const rel = path.relative('public/crash_course', f)
      try {
        const res = await processFile(f, { dryRun, skipAi, forceVisuals })
        if (res.updated) updatedCount++
        console.log(`[${myIdx + 1}/${files.length}] OK ${rel} (updated=${res.updated})`)
      } catch (err) {
        console.error(`[${myIdx + 1}/${files.length}] FAIL ${rel}:`, err?.message || err)
        failed.push({ file: rel, error: err?.message || String(err) })
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  console.log(`Done! Updated: ${updatedCount}/${files.length}, Failed: ${failed.length}`)
  if (failed.length > 0) {
    console.log('Failed list:', JSON.stringify(failed, null, 2))
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
