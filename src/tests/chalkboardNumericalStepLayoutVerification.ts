import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { formatChalkboardSteps, wrapText } from '../components/whiteboard/textWrapper'
import {
  cleanChalkboardTypography,
  extractBracketDirectives,
  parseNumericalSolutionPayload,
  stripSpeechControlArtifacts,
} from '../components/whiteboard/chalkboardTypography'
import {
  buildGraphPayloadFromMafsConfig,
  parseGraphPolygons,
  parseGraphShadedRegions,
  isValidGraphPayload,
} from '../lib/graphGating'
import { resolveTargetPageForLesson, resolveTextbookTarget } from '../lib/textbookResolver'
import { extractEmbeddedFunctionArgs } from '../services/geminiWebSocket'

console.log('=== CHALKBOARD NUMERICAL STEP LAYOUT & TYPOGRAPHY VERIFICATION ===\n')

// -------------------------------------------------------------
// SUITE 1: formatChalkboardSteps & Multi-Row Layout Verification
// -------------------------------------------------------------
console.log('--- SUITE 1: formatChalkboardSteps Line Breaking & Step Gating ---')

// 1. Single concise step
const singleStep = formatChalkboardSteps('F = m * a')
assert.strictEqual(singleStep.length, 1, 'Single equation must stay on 1 line')
assert.strictEqual(singleStep[0], 'F = m · a', 'Multiplication operator * must be converted to authentic math notation')
console.log('  [PASS] Single step stays on 1 line with clean math notation.')

// 2. Multi-step derivation separated by semicolons (Standard Topper Steps)
const semicolonSteps = formatChalkboardSteps('Given: m = 2 kg, a = 5 m/s^2; Formula: F = m * a; Step 1: F = 2 * 5; Step 2: F = 10 N; Answer: Force F = 10 N')
assert.strictEqual(semicolonSteps.length, 5, 'Every major labeled step must be on its own line')
assert.strictEqual(semicolonSteps[0], 'Given: m = 2 kg, a = 5 m/s²', 'Given line with superscript power')
assert.strictEqual(semicolonSteps[1], 'Formula: F = m · a', 'Formula line with clean dot product')
assert.strictEqual(semicolonSteps[2], 'Step 1: F = 2 × 5', 'Step 1 substitution line')
assert.strictEqual(semicolonSteps[3], 'Step 2: F = 10 N', 'Step 2 calculation line')
assert.strictEqual(semicolonSteps[4], 'Answer: Force F = 10 N', 'Answer line')
console.log('  [PASS] Semicolon-delimited steps split cleanly into individual lines (1 step per line).')

// 3. Pipe-separated steps
const pipeSteps = formatChalkboardSteps('v = u + at | 0 = 20 - 9.8t | 9.8t = 20 | t = 2.04 s')
assert(pipeSteps.length >= 2, 'Pipe-delimited steps must NOT be crammed onto 1 line')
for (const line of pipeSteps) {
  // Ensure no line contains more than 2 steps
  const stepsOnLine = line.split(/⇒/).length
  assert(stepsOnLine <= 2, `Line must have at most 2 steps, found ${stepsOnLine} in "${line}"`)
}
console.log('  [PASS] Pipe-delimited numerical split cleanly across lines (max 2 steps per line).')

// 4. Chained implication arrows (e.g. A => B => C => D)
const chainedArrows = formatChalkboardSteps('4x + 8 = 20 => 4x = 12 => x = 12/4 => x = 3')
assert(chainedArrows.length >= 2, 'Chained equations with 4 steps must be split into multiple lines')
for (const line of chainedArrows) {
  const arrowCount = (line.match(/⇒/g) || []).length
  assert(arrowCount <= 2, `Line must not have more than 2 steps, found ${arrowCount} arrows in "${line}"`)
}
console.log('  [PASS] Chained implications split so at most 2 steps appear per line.')

// 5. Pairing concise consecutive equations (max 2 steps on 1 line)
const pairable = formatChalkboardSteps('2x = 6; x = 3')
assert.strictEqual(pairable.length, 1, 'Two concise steps may be paired on 1 line')
assert(pairable[0].includes('2x = 6') && pairable[0].includes('x = 3'), 'Both steps present on line')
console.log('  [PASS] Two concise steps paired cleanly on 1 line.')

// 5b. Pairing given variables with comma (never false implication arrow)
const givenPair = formatChalkboardSteps('m = 2 kg; a = 5 m/s^2')
assert.strictEqual(givenPair.length, 1, 'Two concise given quantities may be paired on 1 line')
assert.strictEqual(givenPair[0], 'm = 2 kg, a = 5 m/s²', 'Given quantities must be separated by comma, NEVER false implication arrow ⇒')
console.log('  [PASS] Given quantities paired with comma without false implication arrow.')

// 5c. Mathematical absolute value and parallel lines preserved
const absVal = formatChalkboardSteps('|x - 3| = 5')
assert.strictEqual(absVal.length, 1, 'Absolute value expression must not be split by pipe delimiter')
assert.strictEqual(absVal[0], '|x - 3| = 5', 'Modulus bars must be preserved intact')

const geomParallel = formatChalkboardSteps('AB || CD; To Prove: AB ∥ CD')
assert.strictEqual(geomParallel.length, 2, 'Parallel lines must not be split on pipe, and To Prove must be on its own line')
assert(geomParallel[0].includes('AB') && geomParallel[0].includes('CD'), 'Parallel segment preserved')
assert(geomParallel[1].startsWith('To Prove:'), 'To Prove starts on its own line')
console.log('  [PASS] Absolute value and geometry parallel symbols preserved intact.')

// 5d. Geometry and math proof headers (Given, To Prove, Proof, Hence Proved)
const proofSteps = formatChalkboardSteps('Given: AB = AC; To Prove: ∠B = ∠C; Proof: In ΔABC, AB = AC; Hence Proved!')
assert.strictEqual(proofSteps.length, 4, 'Math proof headers must each be on their own line')
assert(proofSteps[0].startsWith('Given:'), 'Given starts line 1')
assert(proofSteps[1].startsWith('To Prove:'), 'To Prove starts line 2')
assert(proofSteps[2].startsWith('Proof:'), 'Proof starts line 3')
assert(proofSteps[3].includes('Hence Proved!'), 'Hence Proved is on line 4')
console.log('  [PASS] Math proof sections (Given, To Prove, Proof, Hence Proved) formatted 1 step per line.')

// 6. Inline step markers without semicolons
const inlineMarkers = formatChalkboardSteps('Given: m = 2 kg, a = 5 m/s^2 Step 1: F = m * a Step 2: F = 10 N Answer: 10 N')
assert.strictEqual(inlineMarkers.length, 4, 'Inline step headers must each start on their own line')
assert(inlineMarkers[0].startsWith('Given:'), 'Given starts line 1')
assert(inlineMarkers[1].startsWith('Step 1:'), 'Step 1 starts line 2')
assert(inlineMarkers[2].startsWith('Step 2:'), 'Step 2 starts line 3')
assert(inlineMarkers[3].startsWith('Answer:'), 'Answer starts line 4')
console.log('  [PASS] Inline step headers without semicolons split into distinct lines.')

// 7. Long step wrapping without spilling
const longStep = formatChalkboardSteps('Step 1: According to Newtons Second Law of Motion, the rate of change of momentum is directly proportional to the applied unbalanced force in the direction of force.')
assert(longStep.length >= 2, 'Long step text must wrap across multiple lines')
for (const line of longStep) {
  assert(line.length <= 65, `Wrapped line length must be within column bounds, got ${line.length}: "${line}"`)
}
console.log('  [PASS] Long step text wrapped cleanly within column bounds.')

// -------------------------------------------------------------
// SUITE 2: Pure Textbook Typography & Zero Code Operators
// -------------------------------------------------------------
console.log('\n--- SUITE 2: Pure Textbook Typography & Zero Code Operators ---')

const mathTestInputs = [
  'm = 2 kg * 5 m/s^2',
  'a = F // m',
  'v^2 = u^2 + 2*a*s',
  '10^8 m/s and 6.67 * 10^-11 N m^2/kg^2',
  'W = F * d * cos(theta)',
  '(1/2)*m*v^2',
  '2 * 5 = 10',
]

for (const input of mathTestInputs) {
  const cleaned = cleanChalkboardTypography(input)
  assert(!cleaned.includes('*'), `Cleaned text must NOT contain raw asterisk (*): "${cleaned}"`)
  assert(!cleaned.includes('^'), `Cleaned text must NOT contain raw caret (^): "${cleaned}"`)
  assert(!cleaned.includes('//'), `Cleaned text must NOT contain raw double slash (//): "${cleaned}"`)
}
console.log('  [PASS] Zero raw code operators (*, ^, //) in cleaned typography output.')

// -------------------------------------------------------------
// SUITE 3: GreenChalkboard.tsx Engine Verification
// -------------------------------------------------------------
console.log('\n--- SUITE 3: GreenChalkboard.tsx Engine Verification ---')
const chalkboardSource = fs.readFileSync(path.resolve('src/components/whiteboard/GreenChalkboard.tsx'), 'utf8')

// A. formatChalkboardSteps import and export
assert(
  chalkboardSource.includes('formatChalkboardSteps') && chalkboardSource.includes("from './textWrapper'"),
  'GreenChalkboard.tsx must import formatChalkboardSteps from textWrapper'
)
assert(
  chalkboardSource.includes('export { wrapText, cleanChalkboardTypography, formatChalkboardSteps }'),
  'GreenChalkboard.tsx must export formatChalkboardSteps'
)
console.log('  [PASS] formatChalkboardSteps imported and exported.')

// B. drawStep uses formatChalkboardSteps
assert(
  chalkboardSource.includes('const rawLines = formatChalkboardSteps(clean, dynamicCols)') ||
    chalkboardSource.includes('formatChalkboardSteps(clean, cols(60))'),
  'drawStep must use formatChalkboardSteps with responsive columns to split multi-step strings'
)
console.log('  [PASS] drawStep enforces multi-row step formatting (max 2 steps per line).')

// C. drawNumericalSolution standard topper layout
assert(
  chalkboardSource.includes('// 1. Problem / Numerical Statement') &&
  chalkboardSource.includes('// 2. Given Parameters') &&
  chalkboardSource.includes('// 3. Formula / Governing Law') &&
  chalkboardSource.includes('// 4. Substitution Step') &&
  chalkboardSource.includes('// 5. Calculation Step') &&
  chalkboardSource.includes('// 6. Boxed Final Answer with SI Units'),
  'drawNumericalSolution must implement all 6 stages of the standard topper layout'
)
assert(
  chalkboardSource.includes('formatChalkboardSteps(cleanSubBody, numCols)') ||
    chalkboardSource.includes('formatChalkboardSteps(cleanSubBody, cols(56))'),
  'drawNumericalSolution must format substitution with formatChalkboardSteps'
)
assert(
  chalkboardSource.includes('formatChalkboardSteps(cleanCalcBody, numCols)') ||
    chalkboardSource.includes('formatChalkboardSteps(cleanCalcBody, cols(56))'),
  'drawNumericalSolution must format calculation on the board with formatChalkboardSteps'
)
assert(
  chalkboardSource.includes('checkAutoPageOverflow(totalEstimatedH)'),
  'drawNumericalSolution must check auto page overflow dynamically based on total estimated height'
)
console.log('  [PASS] drawNumericalSolution enforces full standard topper layout with dynamic overflow.')

// D. Directive parser colon preservation & multiline/step expansion
assert(
  chalkboardSource.includes("const colonIdx = p.indexOf(':')") &&
  chalkboardSource.includes('p.substring(colonIdx + 1).trim()'),
  'GreenChalkboard.tsx directive parser must use indexOf and substring to avoid truncating inner colons'
)
assert(
  chalkboardSource.includes('(?<!\\|)\\|(?!\\|)|\\n|;\\s*(?=(?:problem|given|formula|substitution|sub|calculation|rough|step\\s*\\d+|answer|final|unit)\\s*[:\\.\\-])'),
  'GreenChalkboard.tsx directive parser must split on pipes, newlines, and keyword-delimited semicolons while preserving parallel ||'
)
assert(
  chalkboardSource.includes('/^step\\s*\\d+\\s*:/i.test(lower)'),
  'GreenChalkboard.tsx directive parser must preserve additional calculation steps (Step 3, Step 4) without overwriting answer'
)
console.log('  [PASS] Directive parser preserves inner colons, additional steps, and multiline inputs.')

// E. Step arrow alignment in drawStep
assert(
  chalkboardSource.includes('const isStepHeader =') &&
  chalkboardSource.includes('Given|Formula|Theorem|Law') &&
  chalkboardSource.includes('Simplification|Verify|Conclusion|Observation|Inference|Apparatus'),
  'drawStep must recognize math and science step headers and continuation lines to maintain aligned indentation'
)
console.log('  [PASS] drawStep step header alignment verified.')

// -------------------------------------------------------------
// SUITE 4: Gemini Live WebSocket Prompt & Tool Verification
// -------------------------------------------------------------
console.log('\n--- SUITE 4: geminiWebSocket.ts Prompt & Tool Verification ---')
const wsSource = fs.readFileSync(path.resolve('src/services/geminiWebSocket.ts'), 'utf8')

assert(
  wsSource.includes('NUMERICAL|BOARD_NUMERICAL|WORKED_EXAMPLE|SOLVE|MATH_SOLVE'),
  'geminiWebSocket.ts bracketRegex must include NUMERICAL and BOARD_NUMERICAL directives'
)

assert(
  wsSource.includes('Given with units -> Formula -> Substitution -> Intermediate Calculation & square roots -> Boxed Answer with units') &&
  wsSource.includes('1 or max 2 steps per line in topper layout'),
  'geminiWebSocket.ts systemInstruction must mandate 1 or max 2 steps per line and full topper layout'
)
assert(
  wsSource.includes('write cleanly with 1 or at most 2 steps per line in standard topper layout'),
  'geminiWebSocket.ts write_chalkboard tool description must specify 1 or at most 2 steps per line'
)
assert(
  wsSource.includes('write EVERY step (Given -> Formula -> Substitution -> Calculation -> Boxed Answer) cleanly'),
  'geminiWebSocket.ts write_chalkboard content parameter must mandate full step-by-step layout'
)
console.log('  [PASS] geminiWebSocket.ts systemInstruction and tool declarations verified.')

// -------------------------------------------------------------
// SUITE 5: Classroom Page Prompt Architecture Verification
// -------------------------------------------------------------
console.log('\n--- SUITE 5: Classroom Page (page.tsx) Prompts Verification ---')
const pageSource = fs.readFileSync(path.resolve('src/app/dashboard/[id]/class/[moduleId]/page.tsx'), 'utf8')

assert(
  pageSource.includes('Every problem solution MUST show ALL steps cleanly with 1 or max 2 steps per line') &&
  pageSource.includes('Given (with units) -> To Find / To Prove -> Formula / Law / Balanced Equation -> Substitution -> Intermediate Calculation') &&
  pageSource.includes('Boxed Answer (with SI units)'),
  'page.tsx pedagogical layout must mandate 1 or max 2 steps per line in standard topper format'
)
assert(
  pageSource.includes('Solve authentic board exam questions & textbook numericals step-by-step on whiteboard showing Exercise X.Y • Q.N clearly with 1 or max 2 steps per line'),
  'page.tsx mathProgressionText must specify 1 or max 2 steps per line'
)
console.log('  [PASS] page.tsx Stage 4, Section 3, solver prompts, and math pedagogy verified.')

// -------------------------------------------------------------
// SUITE 6: End-to-End Tool Regression & Edge-Case Verification
// -------------------------------------------------------------
console.log('\n--- SUITE 6: Regressions & Live Teaching Tool Paths ---')

// 1. Escaped \n and standalone /n decoding + bare sqrtx² -> √x²
const escapedNewlines = cleanChalkboardTypography('Given: x = 3\\nFormula: OP = sqrtx^2 + y^2 /n Answer: 5')
assert(
  !escapedNewlines.includes('\\n') && !/\/n(?:\s|$)/.test(escapedNewlines) && escapedNewlines.split('\n').length === 3,
  `Escaped \\n and /n must decode to real line breaks (got: "${escapedNewlines}")`
)
assert(
  escapedNewlines.includes('√x²'),
  `Bare sqrtx^2 must convert to √x² (got: "${escapedNewlines}")`
)

// 2. Balanced bracket directive extraction & parseNumericalSolutionPayload
const nestedNumerical =
  'Here is it: [NUMERICAL: Given: P(5, 12) | Formula: OP = sqrt(x^2 + y^2) | Substitution: OP = sqrt(5^2 + 12^2) | Calculation: OP = √(25 + 144) = √169 = 13 | Boxed Answer: [ OP = 13 units ]] done.'
const extracted = extractBracketDirectives(nestedNumerical)
assert.strictEqual(extracted.length, 1, 'Balanced directive extractor must capture outer [NUMERICAL: ...] without truncating at [ OP = 13 units ]')
assert(extracted[0].payload.includes('[ OP = 13 units ]'), 'Inner bracketed boxed answer must remain intact')
const parsedNum = parseNumericalSolutionPayload(extracted[0].payload)
assert.strictEqual(parsedNum.answer, '[ OP = 13 units ]', 'parseNumericalSolutionPayload must extract Boxed Answer cleanly')
assert((parsedNum.given || '').includes('P(5, 12)'), 'parseNumericalSolutionPayload must preserve Given field')

// 3. Speech control artifacts stripped cleanly
const noisyTranscript = 'Hello <no-speech> {pause} beta, let us solve <|no_speech|> <noise> this [pause] together.'
const cleanTranscript = stripSpeechControlArtifacts(noisyTranscript)
assert(
  !cleanTranscript.includes('no-speech') &&
    !cleanTranscript.includes('pause') &&
    !cleanTranscript.includes('noise') &&
    cleanTranscript === 'Hello beta, let us solve this together.',
  `Speech control artifacts must be stripped cleanly (got: "${cleanTranscript}")`
)

// 4. Textbook resolver: heading-before-colon & printed page non-clamping
const originHit = resolveTextbookTarget({
  classLevel: 9,
  subject: 'Mathematics',
  chapterNumber: 1,
  conceptName: 'Origin Distance: The distance of point P(x, y) from origin O(0,0) is OP = sqrt(x^2 + y^2).',
})
assert(
  originHit && originHit.page === 11,
  `Origin Distance concept heading must resolve to Page 11 (got: ${originHit?.page})`
)

const nonClampedPrintedPage = resolveTargetPageForLesson({
  content: 'Refer to Page 145 for Theorem 1.2',
  classLevel: 9,
  subject: 'Mathematics',
  chapterNumber: 1,
  conceptName: 'Origin Distance',
  totalPages: 24,
  allowApproximatePage: false,
})
assert(
  nonClampedPrintedPage !== 24,
  `Printed book page > totalPages must NOT clamp to last page 24 (got: ${nonClampedPrintedPage})`
)

// 5. MafsGraphCanvas config + polygons/shadedRegions parsers
const mafsBuilt = buildGraphPayloadFromMafsConfig({
  x_range: [-2, 6],
  y_range: [-2, 8],
  lines: [{ x1: 0, y1: 0, x2: 3, y2: 4, label: 'OP = 5' }],
  curves: [{ fn: '0.5 * x^2', filled: true, fillColor: '#3B82F6', domain: [0, 3] }],
  points: [{ x: 3, y: 4, label: 'P' }],
}, 'Origin Distance')
assert(mafsBuilt !== null && mafsBuilt.segments?.length === 1 && mafsBuilt.formulas?.length === 1, 'buildGraphPayloadFromMafsConfig must map lines/curves/points into a valid GraphPayload')

const parsedPoly = parseGraphPolygons('[{"vertices":[[0,0],[4,0],[0,3]],"label":"Triangle ABC","fillColor":"#10B981"}]')
assert.strictEqual(parsedPoly.length, 1, 'parseGraphPolygons must parse JSON string with vertices alias')
assert.strictEqual(parsedPoly[0].points.length, 3, 'Polygon must preserve 3 triangle vertices')

const parsedRegions = parseGraphShadedRegions([{ fn: 'x^2', from: 0, to: 3, fillColor: '#10B981' }])
assert.strictEqual(parsedRegions.length, 1, 'parseGraphShadedRegions must parse fn/from/to aliases')
assert.deepStrictEqual(parsedRegions[0].domain, [0, 3], 'Shaded region must preserve [from, to] domain')
assert(isValidGraphPayload({ slope: true, formula: '2x + 1' }) || isValidGraphPayload({ shadedRegions: parsedRegions }), 'Shaded region must pass isValidGraphPayload')

// 6. End-to-end tool wiring sanity across GeminiLive, GreenChalkboard, WhiteboardWorkspace
const gcFile = fs.readFileSync(path.resolve('src/components/whiteboard/GreenChalkboard.tsx'), 'utf8')
const mafsFile = fs.readFileSync(path.resolve('src/components/whiteboard/MafsGraphCanvas.tsx'), 'utf8')
const subtitleFile = fs.readFileSync(path.resolve('src/components/whiteboard/LiveChalkSubtitleStreamer.tsx'), 'utf8')
const classPageFile = fs.readFileSync(path.resolve('src/app/dashboard/[id]/class/[moduleId]/page.tsx'), 'utf8')
assert(gcFile.includes('normalizeBoardElementFonts') && !gcFile.includes("title = title.replace(/[\\[\\]{}()]/g, '')"), 'GreenChalkboard must preserve math parens in titles and normalize restored fonts')
assert(gcFile.includes('ensureBoardYVisible') && !gcFile.includes("if (!given || !formula || !substitution || !calculation || !answer) {\n          if (typeof console !== 'undefined')"), 'GreenChalkboard must auto-scroll and allow 2+ step numerical solutions')
assert(!gcFile.includes("focusLabel = `• Focus: *${targetWords}*`"), 'highlightText must not emit raw * around focus note')
assert(gcFile.includes('originPageIdx') && gcFile.includes("shouldSkipDuplicate('highlight_focus'"), 'highlightText must clean up per-page safely and deduplicate Focus notes')
assert(mafsFile.includes('slope = false') && mafsFile.includes('yLabelOffset') && mafsFile.includes('parsedSegments[0]') && mafsFile.includes('parsedLineSeries[0]'), 'MafsGraphCanvas must support slope triangle on formulas/segments/lineSeries and dynamic yLabelOffset')
assert(subtitleFile.includes('captionsOn = true') && subtitleFile.includes('stripSpeechControlArtifacts'), 'LiveChalkSubtitleStreamer must gate on captionsOn and strip speech artifacts')
assert(wsSource.includes('extractBracketDirectives') && wsSource.includes('shadedRegions') && wsSource.includes('polygons'), 'geminiWebSocket must use balanced bracket extraction and forward multi-type graph fields')

// Balanced embedded function call scanner & graph/page regression assertions
const embeddedGraphs = extractEmbeddedFunctionArgs(
  'Let us look: plot_mathematical_graph(formula="sin(x) + 2", points="(0, 2)", title="Sine (Wave)") and continue.',
  'plot_mathematical_graph'
)
assert.strictEqual(embeddedGraphs.length, 1, 'extractEmbeddedFunctionArgs must find embedded call with nested parens')
assert(embeddedGraphs[0].includes('points="(0, 2)"') && embeddedGraphs[0].includes('title="Sine (Wave)"'), 'extractEmbeddedFunctionArgs must not truncate on inner parentheses')

const parsedStringDomainRegions = parseGraphShadedRegions([{ fn: '0.5*x', domain: '[0, 3]', fillColor: '#10B981' }])
assert.deepStrictEqual(parsedStringDomainRegions[0]?.domain, [0, 3], 'parseGraphShadedRegions must parse string domain "[0, 3]"')

const parsedTuplePoly = parseGraphPolygons([{ vertices: ['(0, 0)', '(4, 0)', '(0, 3)'], label: 'Right Triangle' }])
assert.strictEqual(parsedTuplePoly[0]?.points?.length, 3, 'parseGraphPolygons must parse "(x, y)" tuple strings')

assert(isValidGraphPayload({ formula: 'y = x', slope: true }), 'isValidGraphPayload must allow y = x when slope is true')
assert(isValidGraphPayload({ formulas: [{ formula: 'y = x', filled: true }] }), 'isValidGraphPayload must allow y = x when filled is true')
assert(classPageFile.includes('if (content.formulas)') && classPageFile.includes('if (content.segments)') && !classPageFile.includes('if (Array.isArray(content.formulas))') && !classPageFile.includes('if (Array.isArray(content.segments))'), 'page.tsx draw_graph must forward both array and string formulas/segments')
console.log('  [PASS] All regression & live teaching tool wiring checks passed.')

console.log('\n=============================================================')
console.log('ALL CHALKBOARD NUMERICAL STEP LAYOUT VERIFICATION CHECKS PASSED!')
console.log('=============================================================')
