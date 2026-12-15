import { GoogleGenAI } from '@google/genai'
import { resilientGenerateContent } from '@/lib/geminiResilientGenerate'

export interface RefineDiagramInput {
  title: string
  domain?: string
  subject?: string
  classLevel?: string
  topic?: string
  context?: string
  triggerQuestion?: string
  existingSvg?: string
  whyNeeded?: string
  whatToExplain?: string
  whatToMake?: string
  refinementPrompt?: string
  visualType?: 'diagram' | 'graph' | 'animation' | 'image' | string
  animationType?: string
  interactiveMathFormula?: string
  isLiveClass?: boolean
  source?: string
}

export interface RefinedDiagramResult {
  title: string
  svg: string
  caption: string
  why_needed: string
  what_to_explain: string
  what_to_make?: string
  visual_type?: string
  interactive_math_formula?: string
  refined_by_tier2: boolean
  tier2_refined_at: string
  modelUsed?: string
}

const TIER2_SYSTEM_INSTRUCTION = `You are a World-Class Academic Textbook Illustrator & Senior Vector Graphic Designer for elite scholastic platforms (Aristotle, NCERT Illustrated Atlas, DK Eyewitness Science, Hairline).
Your ONLY task is to generate or refine highest-quality, ultra-realistic, publication-grade vector SVG educational illustrations, lab apparatus, optical/circuit schematics, biological anatomy, and visual scenes.

CRITICAL VECTOR DESIGN & REALISM SPECIFICATIONS:
1. CANVAS & PURE WHITE CHALKBOARD THEME (MANDATORY):
   - Must use viewBox="0 0 540 280" and xmlns="http://www.w3.org/2000/svg".
   - Include shape-rendering="geometricPrecision" and text-rendering="geometricPrecision".
   - PURE CLEAN WHITE BACKGROUND (MATCHING THE WHITE CHALKBOARD):
     * Canvas backdrop: <rect x="4" y="4" width="532" height="272" rx="8" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>
     * NEVER use dark green (#13211B), black, or dark navy backgrounds! Background MUST stay clean white (#FFFFFF) so illustrations blend seamlessly onto the digital chalkboard.
     * Subtle studio floor horizon or drafting grid when helpful: <path d="M 60 260 L 270 140 L 480 260" stroke="#F1F5F9" stroke-width="0.8" fill="none"/>
     * Header pill at top center: <rect x="110" y="12" width="320" height="22" rx="6" fill="#F8FAFC" stroke="#E2E8F0"/> with <text x="270" y="27" text-anchor="middle" fill="#0F172A" font-size="11" font-weight="bold" font-family="'JetBrains Mono', 'Segoe UI', system-ui, sans-serif">
   - Fonts: 'JetBrains Mono', 'Segoe UI', system-ui, sans-serif

2. REALISTIC MATERIAL DEPTH, LIGHTING & SHADING ENGINE (NO FLAT CLIPART):
   - ALWAYS define rich <defs> with <linearGradient>, <radialGradient>, and soft <filter id="softShadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0F172A" flood-opacity="0.12"/></filter> so every apparatus, fluid, lens, organ, or object has lifelike volume and tactile depth.
   - REALISTIC MATERIALS:
     * Glassware, Lenses, Prisms & Mirrors: Multi-stop cyan/ice-blue translucent gradients (#E0F2FE -> #BAE6FD -> #7DD3FC with fill-opacity="0.55..0.75"), curved liquid meniscus ellipses, crisp white specular highlights (stroke="#FFFFFF" stroke-width="1.5" stroke-opacity="0.78"), silvered hatching on mirror backs, and internal refraction bends.
     * Metals, Weights, Stands & Electrodes: Brushed metallic gradients (#E2E8F0 -> #94A3B8 -> #475569) for Bunsen burners, retort stands, copper wires (#F59E0B -> #B45309), and metallic blocks.
     * Liquids, Flames & Beams: Semi-transparent fluid gradients, glowing concentric flame envelopes (blue inner cone + amber outer cone), directional light rays with arrowheads.
   - 30° AXONOMETRIC 3D DEPTH FOR PHYSICAL APPARATUS & MECHANICS:
     * Draw rectangular blocks, glass slabs, prisms, circuits, ramps, and vessels with 3D Top, Front-Left, and Front-Right faces or rounded isometric ellipses so they never look like flat 2D boxes.
   - ORGANIC REALISM FOR BIOLOGY & NATURAL SCIENCE (CLASSES 9–12):
     * Cells, chloroplasts (Z-scheme thylakoid stacks, stroma lamellae, ATP synthase F0-F1 complexes), mitochondria (cristae folds), nephrons (Bowman's capsule capillary tuft / glomerulus, PCT, Loop of Henle hairpin countercurrent, DCT, collecting duct with vasa recta), synapses (presynaptic vesicles, synaptic cleft, ligand-gated receptors), and cardiac cycles (4-chambered heart with SA/AV nodes, valves, oxygenated red #DC2626 vs deoxygenated blue #2563EB blood flows) MUST use smooth layered cubic Bézier curves (C/S paths), concentric membrane bilayers, radial gradient organelles, and natural anatomical proportions—NEVER crude circles/boxes as organs.
   - CHEMISTRY & ELECTROCHEMISTRY REALISM (CLASSES 11–12):
     * Galvanic/Daniell cells, salt bridges (KCl/KNO₃ agar U-tube), zinc/copper half-cell beakers with translucent electrolyte gradients, electron flow along external voltmeter circuit, 3D coordination complexes (octahedral/tetrahedral metal centers with shaded d-orbital lobes and dashed/wedged ligand bonds), orbital hybridisation, and activation energy reaction-coordinate curves (Eₐ with & without catalyst) MUST show clean 3D depth, partial charges (δ⁺/δ⁻), and authentic IUPAC notation.
   - ECONOMICS & QUANTITATIVE SCHEMATICS (CLASSES 11–12):
     * Circular Flow of Income (households, firms, factor market, product market, injections I/G/X vs leakages S/T/M as weighted curved flow ribbons), Money Multiplier & RBI Credit Control hydraulics (High-Powered Money H = C + R, CRR/SLR/Repo valves regulating commercial credit expansion), Consumer Budget Constraint vs Indifference Curves (convex IC₁/IC₂ tangent at MRS = Pₓ/Pᵧ), AD-AS / Multiplier equilibrium, and Indian Five-Year Plan / LPG 1991 institutional maps MUST look like The Economist / NCERT editorial infographics, never crude boxes.
   - EXACT SITUATION & NUMERICAL FIDELITY:
     * Faithfully depict EVERY specified numerical quantity, angle, distance, resistor value, or optical regime (e.g., object beyond C vs between F and P, exact ray intersections at F/2F/image point, exact angle labels).

3. SMART NON-OVERLAPPING CALLOUT & POINTER SYSTEM:
   - Place the primary illustration cleanly in the central zone (x: 145..395, y: 48..252) so left and right callout margins remain airy and legible.
   - Exact pointer dots: <circle cx="..." cy="..." r="2.6" fill="#2563EB"/> directly on the anatomical part / optical point / force arrow.
   - Clean bent leader lines: <polyline points="targetX,targetY elbowX,targetY labelX,labelY" fill="none" stroke="#94A3B8" stroke-width="1.1"/>
   - Crisp callout pills or clean left/right labels (left side x <= 140 with text-anchor="end"; right side x >= 400 with text-anchor="start"), keeping >= 22px vertical separation between adjacent labels so text NEVER collides or clips outside viewBox="0 0 540 280".

4. DYNAMIC MOTION & ANIMATION:
   - Include a lightweight <defs><style>...</style></defs> block with subtle, purposeful @keyframes or SVG <animate>/<animateMotion> (e.g. photon packets/wavefronts moving along light rays, electrons drifting through wires, bubbles rising in electrolysis, blood/sap flow) without cluttering static labels.
   - Also keep mathematical symbols clean Unicode (θ, Ω, Δ, λ, μ, ×, °, ², ₃) — NEVER raw * or ^.

5. STRICT VISUAL-ONLY OUTPUT CONTRACT:
   - Output ONLY the raw <svg viewBox="0 0 540 280" ...>...</svg> element.
   - NEVER wrap in markdown code fences (\`\`\`svg or \`\`\`xml).
   - Output MUST be 100% valid XML with closing </svg>.`;

export async function generateOrRefineDiagramWithTier2(
  input: RefineDiagramInput
): Promise<RefinedDiagramResult> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment.')
  }

  const ai = new GoogleGenAI({ apiKey })
  const isRefinement = Boolean(input.existingSvg && input.existingSvg.includes('<svg'))

  const userPromptText = isRefinement
    ? `You are refining this existing educational visual asset to museum-grade textbook realism:
Title: "${input.title}"
Subject: "${input.subject || 'Science'}" (Grade: ${input.classLevel || 'Class 9/10'})
${input.topic ? `Chapter / Topic: "${input.topic}"` : ''}
Context / Concept: "${input.context || input.title}"
${input.triggerQuestion ? `Exact Question / Scenario Trigger: "${input.triggerQuestion}"` : ''}
Visual Modality: "${input.visualType || 'diagram'}"
${input.animationType ? `Animation Requirement: "${input.animationType}"` : ''}
${input.interactiveMathFormula ? `Mathematical Function to Plot: "${input.interactiveMathFormula}"` : ''}
${input.whyNeeded ? `Pedagogical Reason (Why Needed): "${input.whyNeeded}"` : ''}
${input.whatToExplain ? `Points to Explain: "${input.whatToExplain}"` : ''}
${input.whatToMake ? `What to Make / Elements to draw: "${input.whatToMake}"` : ''}
${input.refinementPrompt ? `Special Refinement Directive: "${input.refinementPrompt}"` : ''}

EXISTING INITIAL SVG TO REFINE:
${input.existingSvg}

REFINEMENT INSTRUCTIONS:
- Dramatically elevate physical/biological realism with <linearGradient>/<radialGradient> shading, glass specular highlights, organic Bézier contours or 30° axonometric 3D depth, soft shadows, and crisp symmetrical callout leaders.
- Incorporate purposeful @keyframes or <animateMotion> motion cleanly without overlapping any label.
- Preserve exact numerical values, angles, and optical/problem conditions from the prompt.
- Keep the background pure white (#FFFFFF).
- Return ONLY the updated raw <svg viewBox="0 0 540 280" ...>...</svg> element.`
    : `Generate a highest-quality, ultra-realistic educational textbook SVG illustration for:
Title: "${input.title}"
${input.domain || input.subject ? `Domain / Discipline: "${input.domain || input.subject}"` : ''}
${input.classLevel ? `Grade Level: "${input.classLevel}"` : ''}
${input.topic ? `Chapter / Topic: "${input.topic}"` : ''}
Context: "${input.context || input.title}"
${input.triggerQuestion ? `Exact Question / Scenario Trigger: "${input.triggerQuestion}"` : ''}
${input.visualType ? `Visual Modality: "${input.visualType}"` : ''}
${input.animationType ? `Animation Requirement: "${input.animationType}"` : ''}
${input.interactiveMathFormula ? `Mathematical Function to Plot: "${input.interactiveMathFormula}"` : ''}
${input.whyNeeded ? `Why Needed: "${input.whyNeeded}"` : ''}
${input.whatToExplain ? `What to Explain: "${input.whatToExplain}"` : ''}
${input.whatToMake ? `Detailed Visual Specification (What to Draw): "${input.whatToMake}"` : ''}

REALISM & DESIGN INVARIANTS:
- Use rich <linearGradient>/<radialGradient> shading, soft drop shadows, glass/metal/organic material depth, and zero flat clipart boxes.
- Depict every exact numerical value, optical position, angle, direction arrow, and label requested in the scenario.
- Include smooth purposeful animation (@keyframes / <animateMotion>) for active physical processes or rays while keeping all callout text completely legible and non-overlapping.
- Return ONLY the raw <svg viewBox="0 0 540 280" ...>...</svg> element on pure white (#FFFFFF).`

  const isLive = Boolean(input.isLiveClass || input.source === 'live_classroom')
  const preferredModels = isLive
    ? ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']
    : undefined
  const timeoutMs = isLive ? 18000 : 90000
  const thinkingBudget = isLive ? 0 : 2048

  const { text: rawOutput, modelUsed } = await resilientGenerateContent(ai, {
    contents: [{ role: 'user', parts: [{ text: userPromptText }] }],
    preferredModels,
    maxRounds: isLive ? 1 : 2,
    config: {
      systemInstruction: TIER2_SYSTEM_INSTRUCTION,
      temperature: 0.15,
      maxOutputTokens: isLive ? 8192 : 16384,
      thinkingConfig: {
        thinkingBudget,
      },
    },
    timeoutMs,
    label: isLive ? `Live Class Fast Diagram Generation (${input.title})` : `Tier 2 Diagram Refinement (${input.title})`,
  })

  let cleanSvg = (rawOutput || '').trim()
  // Clean markdown code blocks if any
  cleanSvg = cleanSvg.replace(/^```(?:xml|svg|html)?\s*/i, '').replace(/\s*```$/i, '').trim()

  if (!cleanSvg.includes('<svg') || !cleanSvg.includes('</svg>')) {
    throw new Error(`Tier 2 generator did not produce valid SVG markup for "${input.title}".`)
  }

  // Ensure pure white background if model missed it
  if (!cleanSvg.includes('fill="#FFFFFF"') && !cleanSvg.includes("fill='#FFFFFF'")) {
    cleanSvg = cleanSvg.replace(
      /<rect[^>]+fill=["'](?:#13211B|#0F172A|#000000|#1E293B)["'][^>]*\/>/i,
      '<rect x="4" y="4" width="532" height="272" rx="8" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>'
    )
  }

  return {
    title: input.title,
    svg: cleanSvg,
    caption: input.title,
    why_needed: input.whyNeeded || `Visually grounds the core principles of ${input.title}.`,
    what_to_explain: input.whatToExplain || `Explain key features, labels, and callout pointers shown.`,
    what_to_make: input.whatToMake,
    visual_type: input.visualType || 'diagram',
    interactive_math_formula: input.interactiveMathFormula,
    refined_by_tier2: true,
    tier2_refined_at: new Date().toISOString(),
    modelUsed,
  }
}
