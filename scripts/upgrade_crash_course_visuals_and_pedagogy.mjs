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

const MERMAID_HEADER_RE =
  /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|sankey-beta|block-beta|xychart-beta|architecture-beta|packet-beta|kanban)\b/i

function isValidMermaidHeader(code) {
  if (!code || typeof code !== 'string') return false
  const first = code
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('%%'))
  return Boolean(first && MERMAID_HEADER_RE.test(first))
}

function tryExtractMafsFromText(raw) {
  if (!raw || typeof raw !== 'string') return null
  const stripped = raw.replace(/^\s*mafs_graph_config\s*:\s*/i, '').trim()
  if (!stripped.startsWith('{')) return null
  try {
    const parsed = JSON.parse(stripped)
    const normalized = normalizeMafsConfig(parsed)
    return isSubstantiveMafsConfig(normalized) ? normalized : null
  } catch {
    return null
  }
}

function synthesizeValidMermaidFallback(cv) {
  const safe = (s) =>
    String(s || '')
      .replace(/[:\[\]{}()"]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 65)
  const title = safe(cv.diagram_title || cv.concept_title || 'Core Concept')
  const explain = safe(cv.what_to_explain || 'Key visual takeaway')
  const analogy = safe(cv.easy_analogy || 'Step-by-step intuition')
  return `mindmap\n  root((${title}))\n    ${explain}\n    ${analogy}`
}

function sanitizeMermaidBlock(code) {
  if (!code || typeof code !== 'string') return ''
  let trimmed = code.replace(/^```(?:mermaid)?\s*/i, '').replace(/```\s*$/, '').trim()
  if (!trimmed) return ''

  // Clean mindmap syntax so stray wrapper brackets or colons never trip Mermaid v11 mindmap parser
  if (/^mindmap\b/i.test(trimmed)) {
    const lines = trimmed.split(/\r?\n/)
    const cleaned = lines.map((line, idx) => {
      if (idx === 0) return 'mindmap'
      const indentMatch = line.match(/^(\s*)(.*)$/)
      const indent = indentMatch ? indentMatch[1] : '  '
      let body = (indentMatch ? indentMatch[2] : line).trim()
      if (!body) return ''
      if (body.startsWith('root(')) {
        const inner = body.replace(/^root\(\((.*)\)\)$/, '$1').replace(/^root\((.*)\)$/, '$1').trim()
        return `${indent}root((${inner.replace(/[:\[\]{}]/g, ' - ').trim()}))`
      }
      body = body
        .replace(/^\[(.+)\]$/, '$1')
        .replace(/^\{(.+)\}$/, '$1')
        .replace(/[\[\]{}]/g, '')
        .replace(/\s*:\s*/g, ' - ')
        .trim()
      return `${indent}${body}`
    })
    return cleaned.filter((l, i) => i === 0 || l.trim().length > 0).join('\n')
  }

  // Ensure node brackets inside flowchart TD / flowchart LR use safe double quotes when containing special chars
  if (/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)/i.test(trimmed)) {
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

function normalizeMafsConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg
  const out = { ...cfg }
  if (Array.isArray(out.domain) && out.domain.length > 2) {
    out.domain = [Number(out.domain[0]), Number(out.domain[out.domain.length - 1])]
  }
  if (Array.isArray(out.range) && out.range.length > 2) {
    out.range = [Number(out.range[0]), Number(out.range[out.range.length - 1])]
  }
  if (Array.isArray(out.formulas)) {
    out.formulas = out.formulas
      .map((f) => {
        if (typeof f === 'string') {
          const rawLabel = f.trim()
          const expr = rawLabel
            .replace(/^\s*y\s*=\s*/i, '')
            .replace(/×/g, '*')
            .replace(/÷/g, '/')
            .replace(/[−–—]/g, '-')
            .trim()
          return { expr, label: rawLabel, color: '#2563EB' }
        }
        if (f && typeof f === 'object' && typeof f.expr === 'string') {
          return {
            ...f,
            expr: f.expr
              .replace(/^\s*y\s*=\s*/i, '')
              .replace(/×/g, '*')
              .replace(/÷/g, '/')
              .replace(/[−–—]/g, '-')
              .trim(),
          }
        }
        return f
      })
      .filter((f) => f && typeof f === 'object' && typeof f.expr === 'string' && f.expr.length > 0)
  }
  if (Array.isArray(out.points)) {
    out.points = out.points
      .map((p) => {
        if (Array.isArray(p) && p.length >= 2) {
          return { x: Number(p[0]), y: Number(p[1]), label: p[2] ? String(p[2]) : `(${p[0]}, ${p[1]})` }
        }
        return p
      })
      .filter((p) => p && typeof p === 'object' && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
  }
  return out
}

function normalizeEconomicsPartBChapter(ch) {
  const chNum = typeof ch.chapter_number === 'number' ? ch.chapter_number : 0
  const subj = String(ch.subject || '').toLowerCase()
  const pdf = String(ch.ncert_pdf_filename || '').toLowerCase()
  const c11Match = pdf.match(/^leec20([1-5])\.pdf$/i)
  if (c11Match) {
    const target = Number(c11Match[1]) + 8
    if (chNum !== target) {
      ch.chapter_number = target
      return true
    }
    return false
  }
  if (/11/.test(String(ch.class_level || '')) && subj.includes('microeconomics') && chNum >= 1 && chNum <= 5) {
    ch.chapter_number = chNum + 8
    return true
  }
  const c12Match = pdf.match(/^keec10([1-8])\.pdf$/i)
  if (c12Match) {
    const target = Number(c12Match[1]) + 6
    if (chNum !== target) {
      ch.chapter_number = target
      return true
    }
    return false
  }
  if (/12/.test(String(ch.class_level || '')) && subj.includes('indian economic development') && chNum >= 1 && chNum <= 8) {
    ch.chapter_number = chNum + 6
    return true
  }
  return false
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
      !/all_chapters|all_\d+_chapters|Complete_CrashCourse|combined|^part_[ab]_(?:introductory|indian_economic)/i.test(entry.name)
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
    if (cv.preferred_tool === 'draw_flowchart' && !isValidMermaidHeader(cv.what_to_make)) return true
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
1. "chapter_mermaid_overview": Valid Mermaid v11 "mindmap" (clean 2-space indentation, plain text labels without square brackets or colons inside node lines) mapping the full chapter architecture cleanly. No raw "*" or "^" anywhere; use Unicode superscripts (², ³, ⁻¹, ⁿ, ×, ÷, →).
2. For EVERY module in payload.modules (keep exact order_index):
   - "easy_intuition":
     * "everyday_hook": 2 crisp sentences using a relatable daily-life Indian analogy (e.g. kirana ledger, cricket run-rate, UPI wallet, metro map, pressure cooker, chai cup) that makes a struggling student immediately say "Oh, that's why!".
     * "simple_rule_of_thumb": 1 memorable single-line takeaway.
     * "board_flow": Exact 3-step live chalkboard order ("Step 1 Visual -> Step 2 Core Rule -> Step 3 Example Check").
   - "concept_visuals": Produce ONE entry for EVERY item in module.key_concepts, matching its exact string in "concept_title"! Vary tools smartly across each chapter so the student never sees only flowcharts:
     * Choose the BEST "preferred_tool" for that concept:
       - Economics curves (PPF, Indifference/Budget, Cost/Revenue, Supply-Demand equilibrium, AD-AS, Consumption/Saving), Statistics bars/scatter, and Chemistry quantitative plots (Henry's law, Raoult's law positive/negative deviation, zero/first-order kinetics [R] vs t and ln[R] vs t, Arrhenius) -> "plot_mathematical_graph" (MUST supply valid non-empty "mafs_graph_config" with domain, range, and formulas/points/segments/bars! Use pure JS math expressions like "x*x - 4", "2*x + 1", "Math.exp(-0.5*x)" in formulas[].expr).
       - Classifications, mechanisms, sequences, cycles, entity relations, timelines, quadrant matrices, shares, and workflows -> "draw_flowchart" selecting the MOST EXPRESSIVE Mermaid v11 diagram type for that concept (DO NOT default everything to flowchart TD!):
         * "mindmap" for taxonomic hierarchies, kingdoms, functional groups, policy pillars
         * "stateDiagram-v2" for cell cycle, Krebs/Calvin cycle, cardiac cycle, SN1/SN2 states, chemical equilibrium shifts, business cycles
         * "sequenceDiagram" for synaptic/hormonal signaling, RBI repo & credit creation transmission, forex/BoP flows, multi-step reaction players
         * "timeline" for Five-Year Plans, 1991 LPG milestones, evolutionary/scientific discoveries
         * "pie" for sectoral GDP/employment composition, atmospheric/biodiversity share
         * "quadrantChart" for Raoult's deviation/azeotropes, market structures, elasticity zones
         * "xychart-beta", "sankey-beta", "erDiagram", "classDiagram", "block-beta", or "flowchart LR" / "flowchart TD"
         Put VALID Mermaid v11 code in "what_to_make" and matching exact header in "mermaid_kind".
       - High-yield CBSE comparisons/distinctions (Micro vs Macro, SN1 vs SN2, C3 vs C4, Prokaryote vs Eukaryote, Direct vs Indirect Tax, Formal vs Informal Sector, Statistics schedules) -> "draw_table" ("what_to_make": exact column headers + 3–5 concrete sample rows).
       - Geometric shapes or crystal/orbital spatial arrangements -> "draw_shape".
       - Realistic anatomical, biological, chemical, or macroeconomic structures (EVERY Biology, Chemistry, and Macro/IED chapter MUST include 'render_svg_diagram' at its best visual moments, e.g. fluid mosaic membrane, Z-scheme chloroplast, nephron, sarcomere, neuron synapse, Daniell/galvanic cell, crystal-field d-orbital splitting, nucleophilic attack, circular flow of national income) -> "render_svg_diagram". "what_to_make" MUST be a rich 35–60 word textbook vector illustration brief specifying exact anatomical/apparatus parts, colors, arrows, callout labels, and key values!
     * "what_to_explain": 2 crisp spoken teacher sentences explaining what colors/regions/arrows the tutor highlights on this visual, ALWAYS ENDING with ONE short focused Socratic checkpoint question ("...?") for the student!
     * "timing_and_cue": Exact classroom trigger timing, e.g. "Step 1 (Visual Hook): Render at start before equations to anchor intuition", or "Step 2 (Mechanism): Reveal step-by-step while explaining".
     * "easy_analogy": Short everyday Indian analogy tied directly to this concept.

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

    // 1.4 Normalize Part B Economics chapter numbers (Class 11 Micro: 9..13, Class 12 IED: 7..14)
    if (normalizeEconomicsPartBChapter(ch)) {
      dirty = true
    }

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

    // 3. Clean existing Mermaid, raw carets, and worked_example mafs configs in modules
    for (const m of ch.modules || []) {
      if (Array.isArray(m.worked_examples)) {
        for (const we of m.worked_examples) {
          if (we?.visual_cue?.mafs_graph_config) {
            we.visual_cue.mafs_graph_config = normalizeMafsConfig(we.visual_cue.mafs_graph_config)
          }
        }
      }
      if (Array.isArray(m.concept_visuals)) {
        for (const cv of m.concept_visuals) {
          if (cv.preferred_tool === 'search_and_show_image' || cv.diagram_type === 'search_and_show_image') {
            cv.preferred_tool = 'render_svg_diagram'
            cv.diagram_type = 'render_svg_diagram'
            dirty = true
          }
          if (cv.preferred_tool === 'draw_flowchart') {
            if (isSubstantiveMafsConfig(cv.mafs_graph_config)) {
              cv.mafs_graph_config = normalizeMafsConfig(cv.mafs_graph_config)
              cv.preferred_tool = 'plot_mathematical_graph'
              cv.diagram_type = 'plot_mathematical_graph'
              dirty = true
            } else {
              const extracted = tryExtractMafsFromText(cv.what_to_make)
              if (extracted) {
                cv.mafs_graph_config = extracted
                cv.preferred_tool = 'plot_mathematical_graph'
                cv.diagram_type = 'plot_mathematical_graph'
                cv.what_to_make = `${cv.diagram_title || cv.concept_title} coordinate plot`
                dirty = true
              } else if (typeof cv.what_to_make === 'string') {
                const fixed = sanitizeMermaidBlock(cv.what_to_make)
                if (fixed !== cv.what_to_make) {
                  cv.what_to_make = fixed
                  dirty = true
                }
              }
            }
          }
        }
      }
    }

    const needsAi = (ch.modules || []).some((m) => moduleNeedsUpgrade(ch, m, options))
    if (needsAi && !options.skipAi) {
      const aiData = await generateUpgradeWithRetry(ch)
      if (!ch.crash_course_meta) ch.crash_course_meta = {}
      if ((!ch.crash_course_meta.chapter_mermaid_overview || options.forceVisuals) && aiData.chapter_mermaid_overview) {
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

          let chosen =
            existing &&
            !options.forceVisuals &&
            !(existing.preferred_tool === 'draw_flowchart' && !isValidMermaidHeader(existing.what_to_make))
              ? { ...existing }
              : generated
              ? { ...generated }
              : existing
              ? { ...existing }
              : null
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

            if (chosen.preferred_tool === 'plot_mathematical_graph') {
              if (!isSubstantiveMafsConfig(chosen.mafs_graph_config)) {
                if (isSubstantiveMafsConfig(generated.mafs_graph_config)) {
                  chosen.mafs_graph_config = normalizeMafsConfig(generated.mafs_graph_config)
                } else if (!chosen.interactive_math_formula) {
                  chosen.preferred_tool = generated.preferred_tool === 'plot_mathematical_graph' ? 'draw_flowchart' : generated.preferred_tool
                  chosen.diagram_type = chosen.preferred_tool
                  if (chosen.preferred_tool === 'draw_flowchart' && generated.what_to_make) {
                    chosen.what_to_make = generated.what_to_make
                  }
                }
              } else {
                chosen.mafs_graph_config = normalizeMafsConfig(chosen.mafs_graph_config)
              }
            }
          }

          if (chosen.preferred_tool === 'plot_mathematical_graph') {
            if (!isSubstantiveMafsConfig(chosen.mafs_graph_config)) {
              const extracted = tryExtractMafsFromText(chosen.what_to_make)
              if (extracted) {
                chosen.mafs_graph_config = extracted
              }
            }
            chosen.mafs_graph_config = normalizeMafsConfig(chosen.mafs_graph_config)
          }
          if (chosen.preferred_tool === 'plot_mathematical_graph' && !isSubstantiveMafsConfig(chosen.mafs_graph_config) && !chosen.interactive_math_formula) {
            if (isValidMermaidHeader(chosen.what_to_make)) {
              chosen.preferred_tool = 'draw_flowchart'
              chosen.diagram_type = 'flowchart'
            } else {
              chosen.preferred_tool = 'draw_flowchart'
              chosen.diagram_type = 'mindmap'
              chosen.mermaid_kind = 'mindmap'
              chosen.what_to_make = synthesizeValidMermaidFallback(chosen)
            }
          }
          if (chosen.preferred_tool === 'draw_flowchart') {
            if (isValidMermaidHeader(chosen.what_to_make)) {
              chosen.what_to_make = sanitizeMermaidBlock(chosen.what_to_make)
            } else {
              chosen.diagram_type = 'mindmap'
              chosen.mermaid_kind = 'mindmap'
              chosen.what_to_make = synthesizeValidMermaidFallback(chosen)
            }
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

function readChaptersFromFiles(filePaths) {
  const out = []
  for (const fp of filePaths) {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
    const arr = Array.isArray(parsed.chapters) ? parsed.chapters : parsed.chapter_number ? [parsed] : []
    for (const ch of arr) out.push(ch)
  }
  return out.sort((a, b) => Number(a.chapter_number || 0) - Number(b.chapter_number || 0))
}

function rebuildFourSubjectBundles() {
  const ccRoot = path.resolve(process.cwd(), 'public', 'crash_course')
  const targets = [
    {
      bundle: path.join(ccRoot, '11', 'CBSE_Class_11_Biology_Crash_Course_Anaxly', 'all_chapters_class_11_biology.json'),
      sources: walkJsonFiles(path.join(ccRoot, '11', 'CBSE_Class_11_Biology_Crash_Course_Anaxly')),
    },
    {
      bundle: path.join(ccRoot, '11', 'CBSE_Class_11_Economics_Crash_Course_Anaxly-v2', 'all_chapters_class_11_economics.json'),
      sources: walkJsonFiles(path.join(ccRoot, '11', 'CBSE_Class_11_Economics_Crash_Course_Anaxly-v2')),
    },
    {
      bundle: path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json', 'part_a_introductory_macroeconomics.json'),
      sources: walkJsonFiles(path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json', 'part_a_macroeconomics')),
    },
    {
      bundle: path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json', 'part_b_indian_economic_development.json'),
      sources: walkJsonFiles(path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json', 'part_b_indian_economic_development')),
    },
    {
      bundle: path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json', 'all_chapters_class12_economics_combined.json'),
      sources: walkJsonFiles(path.join(ccRoot, '12', 'anaxly_class12_economics_2026_27_crash_course_json')),
    },
    {
      bundle: path.join(ccRoot, '12', 'CBSE_Class12_Chemistry_CrashCourse_Anaxly', 'class_12_chemistry_all_chapters.json'),
      sources: walkJsonFiles(path.join(ccRoot, '12', 'CBSE_Class12_Chemistry_CrashCourse_Anaxly')),
    },
  ]

  for (const t of targets) {
    if (!fs.existsSync(t.bundle) || t.sources.length === 0) continue
    const existing = JSON.parse(fs.readFileSync(t.bundle, 'utf8'))
    const mergedChapters = readChaptersFromFiles(t.sources)
    const updated = { ...existing, chapters: mergedChapters }
    fs.writeFileSync(t.bundle, JSON.stringify(updated, null, 2) + '\n', 'utf8')
    console.log(`[RebuildBundle] ${path.relative(process.cwd(), t.bundle)} -> ${mergedChapters.length} chapters`)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const skipAi = args.includes('--skip-ai')
  const forceVisuals = args.includes('--force-visuals')
  const rebuildBundles = args.includes('--rebuild-bundles')
  const filterArg = args.find((a) => a.startsWith('--filter='))?.split('=')[1]
  const limitArg = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || '0')
  const concurrency = Math.max(1, Number(args.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || '3'))

  let files = walkJsonFiles(path.resolve(process.cwd(), 'public', 'crash_course'))
  if (filterArg) {
    const tokens = filterArg
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
    files = files.filter((f) => {
      const low = f.toLowerCase()
      return tokens.some((tok) => low.includes(tok))
    })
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
  if (rebuildBundles && !dryRun) {
    rebuildFourSubjectBundles()
  }
  if (failed.length > 0) {
    console.log('Failed list:', JSON.stringify(failed, null, 2))
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
