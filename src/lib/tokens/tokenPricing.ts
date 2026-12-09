import type { CanonicalToolSlug } from '@/lib/tools/toolsCatalog'

export const CRASH_COURSE_FREE_TOKENS = 20
export const LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN = 1

export interface ToolTokenPricing {
  slug: CanonicalToolSlug
  generateTokens: number
  sketchVisionTokens?: number
  liveTokensPerMin: number
  tierLabel: string
  costReason: string
}

export const TOOL_TOKEN_COSTS: Record<CanonicalToolSlug, ToolTokenPricing> = {
  '3d-models': {
    slug: '3d-models',
    generateTokens: 0,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Interactive WebGL',
    costReason: '0 tokens locally · 1 token/min when taught live by AI tutor',
  },
  'sketch-pad': {
    slug: 'sketch-pad',
    generateTokens: 0,
    sketchVisionTokens: 1,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Canvas + Vision OCR',
    costReason: 'Free canvas · 1 token AI sketch scan · 1 token/min live AI explanation',
  },
  flashcards: {
    slug: 'flashcards',
    generateTokens: 1,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 1 · Light synthesis',
    costReason: '1 token per custom module deck · 1 token/min live recall drill',
  },
  'quick-practice-cards': {
    slug: 'quick-practice-cards',
    generateTokens: 1,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 1 · Rapid sprint',
    costReason: '1 token per 45s sprint deck · 1 token/min live coach',
  },
  'last-minute-revision': {
    slug: 'last-minute-revision',
    generateTokens: 1,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 1 · Revision sheet',
    costReason: '1 token per 60s revision sheet · 1 token/min live recap',
  },
  'chapter-flowcharts': {
    slug: 'chapter-flowcharts',
    generateTokens: 2,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 2 · Concept graph',
    costReason: '2 tokens per chapter map · 1 token/min live walkthrough',
  },
  'question-generator': {
    slug: 'question-generator',
    generateTokens: 2,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 2 · Worked solutions',
    costReason: '2 tokens per solved question set · 1 token/min live coaching',
  },
  'practice-paper': {
    slug: 'practice-paper',
    generateTokens: 3,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 3 · 5-stage blueprint',
    costReason: '3 tokens per full chapter paper · 1 token/min live grading',
  },
  'mock-test': {
    slug: 'mock-test',
    generateTokens: 5,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Tier 4 · Full 80m board paper',
    costReason: '5 tokens per 3-hour mock exam · 1 token/min live examiner',
  },
}

export type DashboardTokenPackId = 'starter_25' | 'booster_60' | 'sprint_150' | 'vault_350'

export interface DashboardTokenPack {
  id: DashboardTokenPackId
  name: string
  tokens: number
  priceInr: number
  amountPaise: number
  perTokenInr: string
  savingsBadge?: string
  popular?: boolean
  summary: string
  studyEquivalents: string[]
}

export const DASHBOARD_TOKEN_PACKS: DashboardTokenPack[] = [
  {
    id: 'starter_25',
    name: 'Starter Refill',
    tokens: 25,
    priceInr: 99,
    amountPaise: 9900,
    perTokenInr: '₹3.96',
    summary: 'Quick top-up for flashcard drills, Sketch Pad doubts, and 20+ live minutes.',
    studyEquivalents: [
      'Up to 25 flashcard or revision decks',
      'Up to 25 mins of live 1-on-1 tool coaching',
      'Never expires',
    ],
  },
  {
    id: 'booster_60',
    name: 'Chapter Booster',
    tokens: 60,
    priceInr: 199,
    amountPaise: 19900,
    perTokenInr: '₹3.32',
    savingsBadge: 'Save 16%',
    popular: true,
    summary: 'Balanced pack for full chapter flowcharts, practice papers, and live tutoring.',
    studyEquivalents: [
      'Covers 10+ chapter flowcharts & papers',
      'Plus 35+ mins of live chalkboard review',
      'Never expires',
    ],
  },
  {
    id: 'sprint_150',
    name: 'Exam Sprint Pack',
    tokens: 150,
    priceInr: 449,
    amountPaise: 44900,
    perTokenInr: '₹2.99',
    savingsBadge: 'Save 24%',
    summary: 'Built for weekly 3-hour board mock tests, question banks, and deep doubt clearing.',
    studyEquivalents: [
      'Up to 10 full 3-hour mock exams + rubrics',
      'Or 100 mins of live AI tool explanations',
      'Never expires',
    ],
  },
  {
    id: 'vault_350',
    name: 'Board Topper Vault',
    tokens: 350,
    priceInr: 899,
    amountPaise: 89900,
    perTokenInr: '₹2.57',
    savingsBadge: 'Save 35% · Best value',
    summary: 'Full exam-season study bank across Class 9–12 Maths & Science tools.',
    studyEquivalents: [
      'Generates dozens of full papers & decks',
      '5+ hours of live 1-on-1 tool tutoring',
      'Never expires',
    ],
  },
]

export function getToolTokenPricing(slug: string | null | undefined): ToolTokenPricing {
  if (slug && slug in TOOL_TOKEN_COSTS) {
    return TOOL_TOKEN_COSTS[slug as CanonicalToolSlug]
  }
  return {
    slug: 'flashcards',
    generateTokens: 1,
    liveTokensPerMin: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
    tierLabel: 'Standard tool',
    costReason: '1 token per run · 1 token/min live tutor',
  }
}

export function getToolGenerationCost(slug: string | null | undefined): number {
  return getToolTokenPricing(slug).generateTokens
}

export function isDashboardTokenPackId(value: unknown): value is DashboardTokenPackId {
  return (
    typeof value === 'string' &&
    DASHBOARD_TOKEN_PACKS.some((pack) => pack.id === value)
  )
}

export function getDashboardTokenPack(packId: unknown): DashboardTokenPack | null {
  if (!isDashboardTokenPackId(packId)) return null
  return DASHBOARD_TOKEN_PACKS.find((p) => p.id === packId) || null
}

export function dispatchTokenBalanceSync(balance: number) {
  if (typeof window === 'undefined' || !Number.isFinite(balance)) return
  window.dispatchEvent(
    new CustomEvent('anaxly:tokens-updated', { detail: { balance: Math.max(0, Math.floor(balance)) } })
  )
}
