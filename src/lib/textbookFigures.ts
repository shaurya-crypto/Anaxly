import figureIndex from './textbookFigureIndex.json'

/**
 * Authentic textbook figures (AGENTS.md #12), bound only to questions that cite them.
 *
 * Index key is `<class>:<subject>:<chapter>`; built from public/extracted_diagrams/<folder>/manifest.json.
 * Folder naming: `math9_chN` / `math10_chN` = Maths, bare `chN` = Class 9 Science (Curiosity).
 * A figure number already carries its chapter (Fig. 10.2 → chapter 10), so only class + subject are needed.
 */
export type TextbookFigure = { id: string; src: string; caption: string }

type Index = Record<string, Record<string, { src: string; caption: string }>>
const INDEX = figureIndex as Index

const FIG_REF = /\b(?:Fig(?:ure)?s?\.?)\s*(\d{1,2})\.(\d{1,2})\s*(?:\(?([a-d])\)(?![a-z]))?/gi

function classNumber(classLevel?: string | null): string | null {
  const m = String(classLevel || '').match(/\b(9|10|11|12)\b/)
  return m ? m[1] : null
}

function subjectKey(subject?: string | null): 'maths' | 'science' | null {
  const s = String(subject || '').toLowerCase()
  if (/math/.test(s)) return 'maths'
  if (/science|physics|chemistry|biology/.test(s)) return 'science'
  return null
}

/**
 * Figures cited in `text` that exist for this class. When `subject` is unknown (e.g. a
 * mixed mock test) a figure is returned only if exactly one subject has it, so we never
 * show the wrong book's diagram.
 */
export function findCitedFigures(
  text: string | null | undefined,
  classLevel?: string | null,
  subject?: string | null
): TextbookFigure[] {
  const cls = classNumber(classLevel)
  if (!text || !cls) return []
  const subj = subjectKey(subject)
  const subjects = subj ? [subj] : (['maths', 'science'] as const)
  const seen = new Set<string>()
  const out: TextbookFigure[] = []

  for (const m of text.matchAll(FIG_REF)) {
    const [ch, n, part] = [m[1], m[2], (m[3] || '').toLowerCase()]
    const hits = subjects
      .map((s) => {
        const chapter = INDEX[`${cls}:${s}:${ch}`]
        return chapter?.[`${ch}.${n}${part}`] || chapter?.[`${ch}.${n}`]
      })
      .filter(Boolean) as { src: string; caption: string }[]
    if (hits.length !== 1) continue
    const hit = hits[0]
    if (seen.has(hit.src)) continue
    seen.add(hit.src)
    out.push({ id: `Fig. ${ch}.${n}${part}`, ...hit })
  }
  return out.slice(0, 3)
}
