/**
 * chalkboardTypography.ts - Master Scientific and Mathematical Typography Engine for Live Chalkboard
 * Eliminates raw programming markers (*, **, //, ^) and formats clean Unicode mathematics,
 * Greek symbols, vectors, exponents, subscripts, and scientific units for both chalkboard notes
 * and live subtitle streaming.
 */

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ', 't': 'ᵗ', 'x': 'ˣ', 'y': 'ʸ', 'k': 'ᵏ',
  'm': 'ᵐ', 'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ', 'd': 'ᵈ', 'e': 'ᵉ',
  'r': 'ʳ', 's': 'ˢ', 'v': 'ᵛ', 'o': 'ᵒ', 'p': 'ᵖ', 'T': 'ᵀ',
}

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
  'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ',
  'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
  'v': 'ᵥ', 'x': 'ₓ', 'y': 'ᵧ', 'c': '꜀',
}

export function toSuperscript(str: string): string {
  return str.split('').map((ch) => SUPERSCRIPT_MAP[ch] || ch).join('')
}

export function toSubscript(str: string): string {
  return str.split('').map((ch) => SUBSCRIPT_MAP[ch] || ch).join('')
}

/**
 * Transforms raw text from AI or textbook into clean, publication-grade chalkboard typography.
 * Strips raw markdown asterisks, converts ^ exponents to Unicode powers, cleans up division/multiplication,
 * renders vectors with combining arrows, and translates LaTeX Greek symbols into clean Unicode glyphs.
 */
function replaceBalancedLatexCommand(
  input: string,
  command: string,
  formatter: (inner: string) => string
): string {
  let out = input
  let safety = 0
  while (safety++ < 25) {
    const idx = out.search(new RegExp(`${command.replace(/\\/g, '\\\\')}\\s*\\{`, 'i'))
    if (idx === -1) break
    const braceStart = out.indexOf('{', idx)
    if (braceStart === -1) break
    let depth = 0
    let braceEnd = -1
    for (let i = braceStart; i < out.length; i++) {
      if (out[i] === '{') depth++
      else if (out[i] === '}') {
        depth--
        if (depth === 0) {
          braceEnd = i
          break
        }
      }
    }
    if (braceEnd === -1) break
    const inner = out.slice(braceStart + 1, braceEnd)
    const replacement = formatter(inner)
    out = out.slice(0, idx) + replacement + out.slice(braceEnd + 1)
  }
  return out
}

function replaceBalancedLatexFrac(input: string): string {
  let out = input
  let safety = 0
  while (safety++ < 25) {
    const idx = out.search(/\\(?:d|t)?frac\s*\{/i)
    if (idx === -1) break
    const numStart = out.indexOf('{', idx)
    if (numStart === -1) break
    let depth = 0
    let numEnd = -1
    for (let i = numStart; i < out.length; i++) {
      if (out[i] === '{') depth++
      else if (out[i] === '}') {
        depth--
        if (depth === 0) {
          numEnd = i
          break
        }
      }
    }
    if (numEnd === -1) break
    let restIdx = numEnd + 1
    while (restIdx < out.length && /\s/.test(out[restIdx])) restIdx++
    if (out[restIdx] !== '{') break
    const denStart = restIdx
    depth = 0
    let denEnd = -1
    for (let i = denStart; i < out.length; i++) {
      if (out[i] === '{') depth++
      else if (out[i] === '}') {
        depth--
        if (depth === 0) {
          denEnd = i
          break
        }
      }
    }
    if (denEnd === -1) break
    const num = out.slice(numStart + 1, numEnd)
    const den = out.slice(denStart + 1, denEnd)
    out = out.slice(0, idx) + `(${num})/(${den})` + out.slice(denEnd + 1)
  }
  return out
}

export function cleanChalkboardTypography(text: string): string {
  if (!text || typeof text !== 'string') return text || ''
  // Normalize to NFC and strip zero-width characters so NFD mojibake (e.g. A\u0303[) heals reliably
  let out = text.normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g, '')

  // 1. Preserve URLs so their slashes, underscores, and characters are never altered
  const urls: string[] = []
  out = out.replace(/(https?:\/\/[^\s\)]+)/gi, (match) => {
    urls.push(match)
    return `###URLHOLDER${urls.length - 1}###`
  })

  // 2. Remove markdown code backticks, collapse double-escaped LaTeX backslashes, and heal mojibake square-root glyphs
  out = out.replace(/`([^`]+)`/g, '$1')
  out = out.replace(/\\\\(?=[A-Za-z])/g, '\\')
  out = out.replace(/âˆ›/g, '∛').replace(/âˆš/g, '√')
  out = out.replace(/\u00C3\s*(?=[\(\[\{\dA-Za-z√])/g, '√')

  // 3. Balanced-brace LaTeX nth-root, square-root, and fraction conversions (handles nested ^{2} cleanly)
  out = out.replace(/\\sqrt\s*\[\s*3\s*\]\s*\{/gi, '\\cbrt{')
  out = replaceBalancedLatexCommand(out, '\\cbrt', (inner) => `∛(${inner})`)
  out = replaceBalancedLatexCommand(out, '\\sqrt', (inner) => `√(${inner})`)
  out = replaceBalancedLatexFrac(out)

  // 4. LaTeX Greek and mathematical replacements
  const latexReplacements: [RegExp, string][] = [
    [/\\theta/gi, 'θ'],
    [/\\alpha/gi, 'α'],
    [/\\beta/gi, 'β'],
    [/\\gamma/gi, 'γ'],
    [/\\Delta/g, 'Δ'],
    [/\\delta/g, 'δ'],
    [/\\epsilon/gi, 'ε'],
    [/\\eta/gi, 'η'],
    [/\\lambda/gi, 'λ'],
    [/\\Lambda/g, 'Λ'],
    [/\\mu/gi, 'μ'],
    [/\\nu/gi, 'ν'],
    [/\\pi/gi, 'π'],
    [/\\Pi/g, 'Π'],
    [/\\rho/gi, 'ρ'],
    [/\\sigma/gi, 'σ'],
    [/\\Sigma/g, 'Σ'],
    [/\\tau/gi, 'τ'],
    [/\\phi/gi, 'φ'],
    [/\\Phi/g, 'Φ'],
    [/\\omega/gi, 'ω'],
    [/\\Omega/g, 'Ω'],
    [/\\int/gi, '∫'],
    [/\\iint/gi, '∬'],
    [/\\oint/gi, '∮'],
    [/\\sum/gi, '∑'],
    [/\\prod/gi, '∏'],
    [/\\angle/gi, '∠'],
    [/\\perp/gi, '⊥'],
    [/\\parallel/gi, '∥'],
    [/\\degree|\\circ/gi, '°'],
    [/\\infty/gi, '∞'],
    [/\\propto/gi, '∝'],
    [/\\partial/gi, '∂'],
    [/\\nabla/gi, '∇'],
    [/\\approx/gi, '≈'],
    [/\\le(?!a)|\\leq/gi, '≤'],
    [/\\ge(?!a)|\\geq/gi, '≥'],
    [/\\ne(?!w)|\\neq/gi, '≠'],
    [/\\pm/gi, '±'],
    [/\\mp/gi, '∓'],
    [/\\times/gi, '×'],
    [/\\cdot/gi, '·'],
    [/\\div/gi, '÷'],
    [/\\rightleftharpoons|\\leftrightharpoons/gi, '⇌'],
    [/\\rightarrow|\\to(?![a-zA-Z])/gi, '→'],
    [/\\Rightarrow/gi, '⇒'],
    [/\\hat\{i\}|\\hat\s+i/gi, 'î'],
    [/\\hat\{j\}|\\hat\s+j/gi, 'ĵ'],
    [/\\hat\{k\}|\\hat\s+k/gi, 'k̂'],
    [/\\vec\{([A-Za-z])\}/g, '$1\u20D7'],
    [/\\vec\s+([A-Za-z])/g, '$1\u20D7'],
    [/\\sqrt\s*([0-9a-zA-Z]+)/g, '√$1'],
    [/\bsqrt\s*\(/gi, '√('],
    [/\\left\s*([\(\[\|])/g, '$1'],
    [/\\right\s*([\)\]\|])/g, '$1'],
  ]

  for (const [regex, rep] of latexReplacements) {
    out = out.replace(regex, rep)
  }

  // 5. Bullet lists at the start of a line or paragraph: * Item -> • Item
  out = out.replace(/(^|\n)\s*\*\s+/g, '$1• ')

  // 6. Degree syntax: ^o, ^\circ, ^deg -> °
  out = out.replace(/\^(?:o|deg|\circ)/gi, '°')

  // 7. Exponent / Power conversions (braced ^{...}, parenthesized ^(...), and bare ^n):
  out = out.replace(/\^\{([\+\-]?[0-9a-zA-Z\+\-\*\/]+)\}/g, (_match, p1) => toSuperscript(p1))
  out = out.replace(/\^\(([\+\-]?[0-9a-zA-Z\+\-\*\/]+)\)/g, (_match, p1) => toSuperscript(p1))
  out = out.replace(/\^([\+\-]?[0-9]+|[a-zA-Z])(?=[^0-9a-zA-Z]|$)/g, (_match, p1) => toSuperscript(p1))

  // 8. Subscript conversions (explicit _{...}, variable_idx, physics/math variables, and safe chemical formulas):
  out = out.replace(/_\{([0-9a-zA-Z\+\-]+)\}/g, (_match, p1) => toSubscript(p1))
  out = out.replace(/(?<=[a-zA-Z\u20D7α-ωΑ-Ω])_([0-9a-zA-Z]{1,3})(?=[^0-9a-zA-Z]|$)/g, (_match, p1) => {
    return toSubscript(p1)
  })
  // Coordinate and kinematic/physics indices without underscore: x1, y1, z1, v0, t1, r1 (case-insensitive)
  // plus m1, u1, a1, q1, k1, n1 (lowercase) and F1, R1, I1, V1, P1, T1 (uppercase, never touching Q1/B1/etc.)
  out = out.replace(/\b([xyzvtr])([0-9])\b/gi, (_match, varName, digit) => `${varName}${toSubscript(digit)}`)
  out = out.replace(/\b([muaqknFRIVPT])([0-9])\b/g, (_match, varName, digit) => `${varName}${toSubscript(digit)}`)

  // Safe chemical formula subscripting (preserves stoichiometric coefficients like 2CO, 2H2O -> 2H₂O)
  const chemFormulaMap: Array<[RegExp, string | ((m: string, coeff: string, mol: string) => string)]> = [
    [/\b(H2SO4)\b/g, 'H₂SO₄'],
    [/\b(H2SO3)\b/g, 'H₂SO₃'],
    [/\b(HNO3)\b/g, 'HNO₃'],
    [/\b(H2CO3)\b/g, 'H₂CO₃'],
    [/\b(H3PO4)\b/g, 'H₃PO₄'],
    [/\b(H2O2)\b/g, 'H₂O₂'],
    [/\b(H2O)\b/g, 'H₂O'],
    [/\b(CO2)\b/g, 'CO₂'],
    [/\b(SO2)\b/g, 'SO₂'],
    [/\b(SO3)\b/g, 'SO₃'],
    [/\b(NO2)\b/g, 'NO₂'],
    [/\b(N2O)\b/g, 'N₂O'],
    [/\b(NH3)\b/g, 'NH₃'],
    [/\b(NH4)\b/g, 'NH₄'],
    [/\b(CH4)\b/g, 'CH₄'],
    [/\b(C2H6)\b/g, 'C₂H₆'],
    [/\b(C2H4)\b/g, 'C₂H₄'],
    [/\b(C2H2)\b/g, 'C₂H₂'],
    [/\b(C3H8)\b/g, 'C₃H₈'],
    [/\b(C6H6)\b/g, 'C₆H₆'],
    [/\b(C6H12O6)\b/g, 'C₆H₁₂O₆'],
    [/\b(C12H22O11)\b/g, 'C₁₂H₂₂O₁₁'],
    [/\b(CaCO3)\b/g, 'CaCO₃'],
    [/\b(Na2CO3)\b/g, 'Na₂CO₃'],
    [/\b(NaHCO3)\b/g, 'NaHCO₃'],
    [/\b(Ca\(OH\)2)\b/g, 'Ca(OH)₂'],
    [/\b(Mg\(OH\)2)\b/g, 'Mg(OH)₂'],
    [/\b(Al\(OH\)3)\b/g, 'Al(OH)₃'],
    [/\b(Fe\(OH\)3)\b/g, 'Fe(OH)₃'],
    [/\b(Pb\(NO3\)2)\b/g, 'Pb(NO₃)₂'],
    [/\b(Ca\(NO3\)2)\b/g, 'Ca(NO₃)₂'],
    [/\b(AgNO3)\b/g, 'AgNO₃'],
    [/\b(CuSO4)\b/g, 'CuSO₄'],
    [/\b(FeSO4)\b/g, 'FeSO₄'],
    [/\b(ZnSO4)\b/g, 'ZnSO₄'],
    [/\b(BaSO4)\b/g, 'BaSO₄'],
    [/\b(Na2SO4)\b/g, 'Na₂SO₄'],
    [/\b(Al2\(SO4\)3)\b/g, 'Al₂(SO₄)₃'],
    [/\b(Al2O3)\b/g, 'Al₂O₃'],
    [/\b(Fe2O3)\b/g, 'Fe₂O₃'],
    [/\b(Fe3O4)\b/g, 'Fe₃O₄'],
    [/\b(MnO2)\b/g, 'MnO₂'],
    [/\b(SiO2)\b/g, 'SiO₂'],
    [/\b(P4O10)\b/g, 'P₄O₁₀'],
    [/\b(P2O5)\b/g, 'P₂O₅'],
    [/\b(KMnO4)\b/g, 'KMnO₄'],
    [/\b(K2Cr2O7)\b/g, 'K₂Cr₂O₇'],
    [/\b(KClO3)\b/g, 'KClO₃'],
    [/\b(CaCl2)\b/g, 'CaCl₂'],
    [/\b(MgCl2)\b/g, 'MgCl₂'],
    [/\b(BaCl2)\b/g, 'BaCl₂'],
    [/\b(AlCl3)\b/g, 'AlCl₃'],
    [/\b(FeCl3)\b/g, 'FeCl₃'],
    [/\b(NH4Cl)\b/g, 'NH₄Cl'],
    [/\b(Cu2O)\b/g, 'Cu₂O'],
    [/\b(Ag2S)\b/g, 'Ag₂S'],
    [/\b(\d*)(O2|N2|H2|Cl2|Br2|I2|F2|O3|CO2|H2O|H2SO4|HNO3|NH3|CH4|SO2|NO2)\b/g, (_m: string, coeff: string, mol: string) => {
      const subMol = mol.replace(/\d+/g, (d: string) => toSubscript(d))
      return `${coeff}${subMol}`
    }],
  ]
  for (const [chemRx, chemRep] of chemFormulaMap) {
    out = out.replace(chemRx, chemRep as any)
  }

  // 9. Double slashes: // -> ÷ (with clean spacing)
  out = out.replace(/\s*\/\/\s*/g, ' ÷ ')

  // 10. Markdown Bold / Italic removal: ***bold italic*** -> bold italic, **bold** -> bold, *italic* -> italic
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1')

  // 11. Asterisks / Multiplications:
  // Number * Number -> Number × Number (e.g. 5 * 10 -> 5 × 10, 6.67 * 10⁻¹¹ -> 6.67 × 10⁻¹¹)
  out = out.replace(/([0-9\.\)\]])\s*\*\s*([0-9\(\[\+\-])/g, '$1 × $2')
  // Variable * Variable -> Variable · Variable (e.g. m * a -> m · a, u * t -> u · t)
  out = out.replace(/([a-zA-Z\u20D7α-ωΑ-Ω⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉])\s*\*\s*([a-zA-Z\u20D7α-ωΑ-Ω⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉])/g, '$1 · $2')
  // Number or ) * Variable (e.g. 2 * a * s -> 2 · a · s, (½)*a -> (½) · a)
  out = out.replace(/([0-9\)])\s*\*\s*([a-zA-Z\u20D7α-ωΑ-Ω])/g, '$1 · $2')
  out = out.replace(/([a-zA-Z\u20D7α-ωΑ-Ω])\s*\*\s*([0-9\()])/g, '$1 · $2')
  // Isolated * with spaces: " * " -> " × "
  out = out.replace(/\s+\*\s+/g, ' × ')
  // Standalone asterisks remaining from markdown italics
  out = out.replace(/(^|\s)\*([a-zA-Z0-9\s]+)\*(\s|$)/g, '$1$2$3')
  // Guarantee zero stray raw asterisks on chalkboard
  out = out.replace(/\*/g, '·')

  // 12. Common math symbols & comparisons:
  out = out.replace(/(?<=[a-zA-Z0-9\s])\|\|(?=[a-zA-Z0-9\s])/g, ' ∥ ')
  out = out.replace(/<=\s*/g, '≤ ')
  out = out.replace(/>=\s*/g, '≥ ')
  out = out.replace(/!=\s*/g, '≠ ')
  out = out.replace(/~=\s*/g, '≈ ')
  out = out.replace(/\+\s*-\s*|\+\/-/g, '±')
  out = out.replace(/->\s*/g, '→ ')
  out = out.replace(/=>\s*/g, '⇒ ')
  out = out.replace(/<->\s*/g, '↔ ')
  out = out.replace(/<=>/g, '⇌ ')
  // Clean up orphan cadence markers like "Model" or "Model Problem" into proper academic headers
  out = out.replace(/^(\s*[→\->]\s*)?Model\s*$/gim, '$1Worked Example:')
  out = out.replace(/^(\s*[→\->]\s*)?Model\s*[:\-]\s*/gim, '$1Worked Example: ')

  // 13. Standalone common fractions: (1/2) -> ½, 1/2 -> ½, 1/4 -> ¼, 3/4 -> ¾, 1/3 -> ⅓, 2/3 -> ⅔
  out = out.replace(/(^|[\s\(\+\-\=])1\/2(?=[\s\)\+\-\*·×]|$)/g, '$1½')
  out = out.replace(/(^|[\s\(\+\-\=])1\/4(?=[\s\)\+\-\*·×]|$)/g, '$1¼')
  out = out.replace(/(^|[\s\(\+\-\=])3\/4(?=[\s\)\+\-\*·×]|$)/g, '$1¾')
  out = out.replace(/(^|[\s\(\+\-\=])1\/3(?=[\s\)\+\-\*·×]|$)/g, '$1⅓')
  out = out.replace(/(^|[\s\(\+\-\=])2\/3(?=[\s\)\+\-\*·×]|$)/g, '$1⅔')

  // Guarantee zero stray raw carets on chalkboard
  out = out.replace(/\^([0-9a-zA-Z]+)/g, (_match, p1) => toSuperscript(p1))
  out = out.replace(/\^/g, '')

  // 14. Restore URLs
  urls.forEach((url, i) => {
    out = out.split(`###URLHOLDER${i}###`).join(url)
  })

  return out
}

/**
 * Returns true if text contains mathematical or scientific symbols/roots/scripts where crisp
 * sans-serif typography guarantees faithful glyph rendering (e.g. √, ∫, θ, x₂, H₂O, ⇌).
 */
export function hasMathUnicode(text: string): boolean {
  if (!text) return false
  return /[√∛∜∫∬∮∑∏∂∇θΔλπΩαβγστφω±×÷·≤≥≠≈→⇒↔⇌∠⊥∥∞∝∓°½¼¾⅓⅔⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/.test(text)
}
