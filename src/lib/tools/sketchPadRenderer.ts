export type SketchTool = 'pen' | 'highlighter' | 'line' | 'rect' | 'circle' | 'eraser'
export type PaperTheme = 'grid' | 'axes' | 'chalkboard' | 'plain'

export interface StrokeItem {
  tool: SketchTool
  color: string
  width: number
  points: Array<{ x: number; y: number }>
}

export interface SketchPadAnalysis {
  problemStatement: string
  equationsAndGiven: string[]
  diagramDescription: string
  detectedTopic: string
  subjectGuess?: string
}

export interface SketchPadArtifactPayload {
  strokes: StrokeItem[]
  paper: PaperTheme
  problemText?: string
  imageDataUrl?: string | null
  analysis?: SketchPadAnalysis | null
  analyzedStrokeCount?: number
}

export function drawSketchStrokesOnCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  items: StrokeItem[],
  paper: PaperTheme,
  inFlight?: StrokeItem | null,
  opts?: { sourceWidth?: number; sourceHeight?: number }
) {
  const srcW = opts?.sourceWidth || w
  const srcH = opts?.sourceHeight || h
  const scaleX = w / srcW
  const scaleY = h / srcH

  // Paper surface
  ctx.fillStyle = paper === 'chalkboard' ? '#13211B' : '#FFFDF9'
  ctx.fillRect(0, 0, w, h)

  if (paper === 'grid') {
    ctx.fillStyle = '#94A3B8'
    const stepX = 28 * scaleX
    const stepY = 28 * scaleY
    for (let x = stepX; x < w; x += stepX) {
      for (let y = stepY; y < h; y += stepY) {
        ctx.beginPath()
        ctx.arc(x, y, Math.max(1, 1.2 * scaleX), 0, Math.PI * 2)
        ctx.fill()
      }
    }
  } else if (paper === 'axes') {
    ctx.strokeStyle = '#CBD5E1'
    ctx.lineWidth = Math.max(0.8, scaleX)
    const stepX = 40 * scaleX
    const stepY = 40 * scaleY
    for (let x = 0; x < w; x += stepX) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (let y = 0; y < h; y += stepY) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
    ctx.strokeStyle = '#1F3852'
    ctx.lineWidth = Math.max(1.5, 2 * scaleX)
    ctx.beginPath()
    ctx.moveTo(w / 2, 0)
    ctx.lineTo(w / 2, h)
    ctx.moveTo(0, h / 2)
    ctx.lineTo(w, h / 2)
    ctx.stroke()
  }

  const all = inFlight ? [...items, inFlight] : items
  for (const s of all) {
    if (!s?.points?.length) continue
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle =
      s.tool === 'eraser' ? (paper === 'chalkboard' ? '#13211B' : '#FFFDF9') : s.color
    const baseW =
      s.tool === 'eraser' ? s.width * 5 : s.tool === 'highlighter' ? s.width * 4 : s.width
    ctx.lineWidth = Math.max(1, baseW * Math.min(scaleX, scaleY))
    ctx.globalAlpha = s.tool === 'highlighter' ? 0.32 : 1

    const first = { x: s.points[0].x * scaleX, y: s.points[0].y * scaleY }
    const last = {
      x: s.points[s.points.length - 1].x * scaleX,
      y: s.points[s.points.length - 1].y * scaleY,
    }

    if (s.tool === 'line') {
      ctx.beginPath()
      ctx.moveTo(first.x, first.y)
      ctx.lineTo(last.x, last.y)
      ctx.stroke()
    } else if (s.tool === 'rect') {
      ctx.strokeRect(first.x, first.y, last.x - first.x, last.y - first.y)
    } else if (s.tool === 'circle') {
      const r = Math.hypot(last.x - first.x, last.y - first.y)
      ctx.beginPath()
      ctx.arc(first.x, first.y, r, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.moveTo(first.x, first.y)
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * scaleX, s.points[i].y * scaleY)
      }
      ctx.stroke()
    }
    ctx.restore()
  }
}

/**
 * Renders the student's sketch canvas to a compact high-DPI JPEG data URL suitable for
 * Vision OCR, Gemini Live inlineData image frames, and chalkboard display.
 */
export function renderSketchToDataUrl(
  strokes: StrokeItem[],
  paper: PaperTheme,
  sourceCanvas?: HTMLCanvasElement | null
): string | null {
  if (typeof document === 'undefined') return null
  if (sourceCanvas && strokes.length === 0) {
    return null
  }
  const targetW = 1120
  const targetH = 576
  const offscreen = document.createElement('canvas')
  offscreen.width = targetW
  offscreen.height = targetH
  const ctx = offscreen.getContext('2d')
  if (!ctx) return null

  drawSketchStrokesOnCanvas(ctx, targetW, targetH, strokes, paper, null, {
    sourceWidth: sourceCanvas?.width || 1400,
    sourceHeight: sourceCanvas?.height || 720,
  })

  try {
    return offscreen.toDataURL('image/jpeg', 0.86)
  } catch {
    return null
  }
}

/**
 * Summarizes stroke primitives & canvas spatial zones when raw vision/OCR isn't available yet.
 */
export function summarizeSketchGeometry(strokes: StrokeItem[]): string {
  if (!Array.isArray(strokes) || strokes.length === 0) {
    return 'Canvas has 0 strokes (blank canvas).'
  }
  const counts: Record<string, number> = {}
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const s of strokes) {
    const k = s?.tool || 'pen'
    counts[k] = (counts[k] || 0) + 1
    for (const pt of s?.points || []) {
      if (pt.x < minX) minX = pt.x
      if (pt.y < minY) minY = pt.y
      if (pt.x > maxX) maxX = pt.x
      if (pt.y > maxY) maxY = pt.y
    }
  }

  const breakdown = Object.entries(counts)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ')

  const bounds =
    Number.isFinite(minX) && Number.isFinite(maxX)
      ? `; drawn region (${Math.round(minX)},${Math.round(minY)}) to (${Math.round(maxX)},${Math.round(maxY)}) on 1400×720 canvas`
      : ''

  return `${strokes.length} total strokes (${breakdown})${bounds}`
}
