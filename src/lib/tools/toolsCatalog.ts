import { cdnAssetUrl } from '@/lib/cdnUrl'

export type CanonicalToolSlug =
  | 'mock-test'
  | 'chapter-flowcharts'
  | 'practice-paper'
  | '3d-models'
  | 'flashcards'
  | 'quick-practice-cards'
  | 'sketch-pad'
  | 'last-minute-revision'

export type ToolCategory = 'exam' | 'visual' | 'revision' | 'workspace'

export interface StudyToolDefinition {
  slug: CanonicalToolSlug
  title: string
  shortLabel: string
  description: string
  metaLabel: string
  category: ToolCategory
  icon: string
  imageSrc: string
  imageAlt: string
  requiresChapter: boolean
  comingSoon?: boolean
  featured?: 'hero-left' | 'hero-right'
}

export const STUDY_TOOLS_CATALOG: StudyToolDefinition[] = [
  {
    slug: 'mock-test',
    title: '3-hour mock test',
    shortLabel: 'Mock test',
    description:
      'Timed 180-minute, 80-mark board examination with Sections A to E and step-marking evaluation. Launching soon.',
    metaLabel: 'Coming soon',
    category: 'exam',
    icon: 'timer',
    imageSrc: cdnAssetUrl('/tool-cards/mock-test.jpg'),
    imageAlt: 'Brass mechanical stopwatch beside a Prussian blue examination booklet and fountain pen on vellum paper',
    requiresChapter: false,
    comingSoon: true,
    featured: 'hero-left',
  },
  {
    slug: 'last-minute-revision',
    title: 'Last minute revision',
    shortLabel: 'Last minute revision',
    description:
      'Select any chapter to jump straight into a high-speed rapid-revision classroom using full Crash Course modules.',
    metaLabel: 'Fast live revision · Crash Course',
    category: 'revision',
    icon: 'menu_book',
    imageSrc: cdnAssetUrl('/tool-cards/last-minute-revision.jpg'),
    imageAlt: 'Open leather-bound pocket revision notebook with highlighted summary strips, parabola graph, and reading spectacles',
    requiresChapter: true,
    featured: 'hero-right',
  },
  {
    slug: 'chapter-flowcharts',
    title: 'Full chapter flow charts',
    shortLabel: 'Chapter flowcharts',
    description:
      'Pick a subject, chapter, and complexity level to generate a persisted flowchart, zoom full screen, and teach live in class.',
    metaLabel: 'Simple / Medium / Detailed',
    category: 'visual',
    icon: 'account_tree',
    imageSrc: cdnAssetUrl('/tool-cards/chapter-flowcharts.jpg'),
    imageAlt: 'Architectural isometric concept flowchart drawn in Prussian indigo ink with brass drafting compasses',
    requiresChapter: true,
  },
  {
    slug: 'practice-paper',
    title: 'Generate practice paper for selected chapter',
    shortLabel: 'Practice paper',
    description:
      'NCERT PDF-grounded chapter question paper with unseen question bank serving and untimed exam-room practice.',
    metaLabel: 'CBSE PDF bank · Untimed exam',
    category: 'exam',
    icon: 'description',
    imageSrc: cdnAssetUrl('/tool-cards/practice-paper.jpg'),
    imageAlt: 'Bound examination paper manuscript with five-stage blueprint header, wooden ruler, pencil, and cobalt seal',
    requiresChapter: true,
  },
  {
    slug: '3d-models',
    title: '3D interactive models',
    shortLabel: '3D models',
    description:
      'Rotate solids, slice cones and cylinders with tilted cross-section planes, and inspect live surface area and volume formulas.',
    metaLabel: 'Interactive WebGL solids',
    category: 'visual',
    icon: 'view_in_ar',
    imageSrc: cdnAssetUrl('/tool-cards/3d-models.jpg'),
    imageAlt: 'Cylinder, cone intersected by an angled cross-section plane, and sphere with inscribed octahedron on an isometric grid',
    requiresChapter: false,
  },
  {
    slug: 'flashcards',
    title: 'Flash cards',
    shortLabel: 'Flash cards',
    description:
      'Choose subject, chapter, detailing level, and card count to synthesize original active-recall decks saved to your library.',
    metaLabel: 'Crash Course AI · Custom deck',
    category: 'revision',
    icon: 'style',
    imageSrc: cdnAssetUrl('/tool-cards/flashcards.jpg'),
    imageAlt: 'Isometric tray of tabbed archival index flashcards with the active card lifted above the deck',
    requiresChapter: true,
  },
  {
    slug: 'quick-practice-cards',
    title: 'Quick last minute question practice cards',
    shortLabel: 'Quick practice cards',
    description:
      'Pick detailing and card count for rapid exam question-and-answer cards with crisp step-by-step solutions saved to your DB.',
    metaLabel: 'Question & Answer · Custom deck',
    category: 'revision',
    icon: 'bolt',
    imageSrc: cdnAssetUrl('/tool-cards/quick-practice-cards.jpg'),
    imageAlt: 'Brass sand hourglass beside fanned rapid-practice question cards with a highlighted correct answer',
    requiresChapter: true,
  },
  {
    slug: 'sketch-pad',
    title: 'Sketch pad',
    shortLabel: 'Sketch pad',
    description:
      'Freehand rough-work and geometry canvas with pen, chalk, straightedge shapes, coordinate grids, and saved boards.',
    metaLabel: 'Rough work & geometry',
    category: 'workspace',
    icon: 'draw',
    imageSrc: cdnAssetUrl('/tool-cards/sketch-pad.jpg'),
    imageAlt: 'Spiral-bound dot-grid sketchbook showing compass arcs, triangle altitude construction, fineliner pen, and block eraser',
    requiresChapter: false,
  },
]

export const TOOL_SLUG_ALIASES: Record<string, CanonicalToolSlug> = {
  'mock-test': 'mock-test',
  '3-hour-mock-test': 'mock-test',
  mock: 'mock-test',
  'chapter-flowcharts': 'chapter-flowcharts',
  flowcharts: 'chapter-flowcharts',
  flowchart: 'chapter-flowcharts',
  'question-generator': 'practice-paper',
  questions: 'practice-paper',
  'practice-paper': 'practice-paper',
  paper: 'practice-paper',
  '3d-models': '3d-models',
  '3d': '3d-models',
  flashcards: 'flashcards',
  'flash-cards': 'flashcards',
  'quick-practice-cards': 'quick-practice-cards',
  'quick-cards': 'quick-practice-cards',
  blitz: 'quick-practice-cards',
  'sketch-pad': 'sketch-pad',
  sketchpad: 'sketch-pad',
  'last-minute-revision': 'last-minute-revision',
  'rapid-revision': 'last-minute-revision',
  revision: 'last-minute-revision',
}

export function resolveCanonicalToolSlug(raw?: string | null): CanonicalToolSlug | null {
  if (!raw) return null
  const clean = raw.trim().toLowerCase()
  return TOOL_SLUG_ALIASES[clean] || null
}

export function getToolDefinition(raw?: string | null): StudyToolDefinition | null {
  const slug = resolveCanonicalToolSlug(raw)
  if (!slug) return null
  return STUDY_TOOLS_CATALOG.find((t) => t.slug === slug) || null
}

export function getToolHref(
  userId: string,
  slug: CanonicalToolSlug,
  generatedId?: string | null,
  query?: Record<string, string | undefined>
): string {
  const base = `/dashboard/${userId}/tool/${slug}${generatedId ? `/${encodeURIComponent(generatedId)}` : ''}`
  if (!query) return base
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v) sp.set(k, v)
  }
  const qs = sp.toString()
  return qs ? `${base}?${qs}` : base
}

export function getArtifactOpenHref(
  userId: string,
  slug: CanonicalToolSlug,
  artifactId: string,
  query?: Record<string, string | undefined>
): string {
  const encodedId = encodeURIComponent(artifactId)
  let base: string
  if (slug === 'chapter-flowcharts') {
    base = `/dashboard/${userId}/flowchart/${encodedId}`
  } else if (slug === 'practice-paper') {
    base = `/dashboard/${userId}/exam/${encodedId}`
  } else if (slug === 'flashcards') {
    base = `/dashboard/${userId}/flashcards/${encodedId}`
  } else if (slug === 'quick-practice-cards') {
    base = `/dashboard/${userId}/quick-practice-cards/${encodedId}`
  } else {
    return getToolHref(userId, slug, artifactId, query)
  }

  const sp = new URLSearchParams()
  if (slug === 'practice-paper') {
    sp.set('source', 'practice-paper')
  }
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v) sp.set(k, v)
    }
  }
  const qs = sp.toString()
  return qs ? `${base}?${qs}` : base
}

export interface PersistedToolArtifact<T = any> {
  id: string
  toolSlug: CanonicalToolSlug
  title: string
  chapterTitle?: string
  subject?: string
  createdAt: string
  payload: T
  solved?: boolean
  scorePercent?: number | null
  earnedMarks?: number | null
  solvedAt?: string | null
}

const artifactStorageKey = (userId: string, slug: CanonicalToolSlug) =>
  `anaxly.tool.${slug}.v1.${userId}`

const sketchLatestKey = (artifactId: string) => `anaxly.sketch.latest.${artifactId}`

export function listPersistedToolArtifacts<T = any>(
  userId: string,
  slug: CanonicalToolSlug
): PersistedToolArtifact<T>[] {
  if (typeof window === 'undefined' || !userId) return []
  try {
    const raw = window.localStorage.getItem(artifactStorageKey(userId, slug))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function getPersistedToolArtifact<T = any>(
  userId: string,
  slug: CanonicalToolSlug,
  artifactId: string
): PersistedToolArtifact<T> | null {
  if (typeof window !== 'undefined' && slug === 'sketch-pad' && artifactId) {
    try {
      const ssRaw = window.sessionStorage.getItem(sketchLatestKey(artifactId))
      if (ssRaw) {
        const parsed = JSON.parse(ssRaw)
        if (parsed && parsed.id === artifactId) return parsed
      }
    } catch {}
  }
  const list = listPersistedToolArtifacts<T>(userId, slug)
  return list.find((item) => item.id === artifactId) || null
}

export function savePersistedToolArtifact<T = any>(
  userId: string,
  artifact: PersistedToolArtifact<T>
): PersistedToolArtifact<T> {
  if (typeof window === 'undefined' || !userId) return artifact
  if (artifact.toolSlug === 'sketch-pad') {
    try {
      window.sessionStorage.setItem(sketchLatestKey(artifact.id), JSON.stringify(artifact))
    } catch {}
  }
  try {
    const existing = listPersistedToolArtifacts<T>(userId, artifact.toolSlug).filter(
      (x) => x.id !== artifact.id
    )
    const next = [artifact, ...existing].slice(0, 20)
    try {
      window.localStorage.setItem(artifactStorageKey(userId, artifact.toolSlug), JSON.stringify(next))
    } catch {
      // Trim imageDataUrl from older entries and retry on quota pressure
      const trimmed = next.slice(0, 8).map((entry, idx) => {
        if (idx >= 2 && entry?.payload && typeof entry.payload === 'object' && 'imageDataUrl' in (entry.payload as any)) {
          const clonePayload = { ...(entry.payload as any) }
          delete clonePayload.imageDataUrl
          return { ...entry, payload: clonePayload }
        }
        return entry
      })
      window.localStorage.setItem(artifactStorageKey(userId, artifact.toolSlug), JSON.stringify(trimmed))
    }
  } catch {}
  return artifact
}

export function createToolArtifactId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  const ts = Date.now().toString(36).slice(-4)
  return `${prefix}-${ts}${rand}`
}
