/**
 * boardLayout.ts - Pure geometry helpers for non-overlapping whiteboard element placement.
 * Guarantees images, diagrams, boxes, and notes stay strictly below titles/underlines
 * and never collide on narrow or wide canvases.
 */

export const BOARD_FONT_FAMILY = 5 as const // Excalidraw FontFamily.Excalifont

export interface BoardRect {
  x: number
  y: number
  right: number
  bottom: number
}

export interface ImagePlacementResult {
  x: number
  y: number
  width: number
  height: number
  dockedRight: boolean
  titleBottomY: number
}

function estimateElementHeight(el: any): number {
  if (typeof el?.height === 'number' && el.height > 0) return el.height
  if (el?.type === 'line') {
    const pts = Array.isArray(el.points) ? el.points : []
    const ys = pts.map((p: any) => (Array.isArray(p) ? Number(p[1] || 0) : 0))
    const span = ys.length > 0 ? Math.max(...ys) - Math.min(...ys) : 0
    return Math.max(4, span)
  }
  if (el?.type === 'text' && el.text) {
    const lines = String(el.text).split('\n').length
    const fs = Number(el.fontSize || 24)
    return lines * Math.round(fs * 1.38) + 10
  }
  if (el?.type === 'rectangle') return 60
  return 30
}

function estimateElementWidth(el: any): number {
  if (typeof el?.width === 'number' && el.width > 0) return el.width
  if (el?.type === 'line') {
    const pts = Array.isArray(el.points) ? el.points : []
    const xs = pts.map((p: any) => (Array.isArray(p) ? Number(p[0] || 0) : 0))
    return xs.length > 0 ? Math.max(0, Math.max(...xs) - Math.min(...xs)) : 0
  }
  if (el?.type === 'text' && el.text) {
    const longest = Math.max(...String(el.text).split('\n').map((l) => l.length))
    return Math.ceil(longest * Number(el.fontSize || 16) * 0.62)
  }
  return 120
}

export function getTitleBottomY(elements: any[]): number {
  if (!Array.isArray(elements) || elements.length === 0) return 40
  let maxBottom = 40
  for (const el of elements) {
    if (!el || el.isDeleted) continue
    if (el.customData?.isTitle === true || el.id?.startsWith('header_')) {
      const top = typeof el.y === 'number' ? el.y : 40
      const bottom = top + estimateElementHeight(el)
      if (bottom > maxBottom) maxBottom = bottom
    }
  }
  return maxBottom
}

export function getRightDockedBounds(elements: any[]): BoardRect | null {
  if (!Array.isArray(elements) || elements.length === 0) return null
  for (const el of elements) {
    if (!el || el.isDeleted) continue
    if (
      el.customData?.isRightDocked === true ||
      (el.customData?.isRightDocked !== false && el.type === 'image' && typeof el.x === 'number' && el.x >= 440)
    ) {
      const x = Number(el.x || 0)
      const y = Number(el.y || 0)
      const w = estimateElementWidth(el)
      const h = estimateElementHeight(el)
      return { x, y, right: x + w, bottom: y + h }
    }
  }
  return null
}

export function computeImagePlacement(params: {
  existingElements: any[]
  startX: number
  startY: number
  inlineStartY: number
  imgWidth: number
  imgHeight: number
  maxInlineWidth: number
  wrapFactor: number
  canvasWidth?: number
}): ImagePlacementResult {
  const {
    existingElements,
    startX,
    startY,
    inlineStartY,
    imgWidth,
    imgHeight,
    maxInlineWidth,
    wrapFactor,
    canvasWidth = 1120,
  } = params

  const titleBottomY = getTitleBottomY(existingElements)
  const minClearY = Math.max(titleBottomY + 22, 102)

  // Always keep images inline below existing notes/content (never docked to the right side)
  // and clear the bottom of every non-title, non-skeleton element so visuals never overlap prior content.
  let maxElementClearY = minClearY
  for (const el of existingElements || []) {
    if (!el || el.isDeleted) continue
    if (
      el.customData?.isRough === true ||
      el.customData?.isTitle === true ||
      el.customData?.isDiagramSkeleton === true ||
      el.id?.startsWith('header_')
    ) {
      continue
    }
    if (typeof el.y !== 'number') continue
    const elBottom = Number(el.y) + estimateElementHeight(el)
    if (elBottom + 20 > maxElementClearY) {
      maxElementClearY = elBottom + 20
    }
  }

  // Keep images inline below existing notes, sized generously so diagrams are crisp and readable
  // even when fetched from medium-resolution web sources (scale up small images gently, cap at 620x360).
  const inlineMaxW = Math.min(maxInlineWidth, 620, Math.max(360, canvasWidth - startX - 60))
  const inlineMaxH = 360
  const maxScale = Math.min(inlineMaxW / Math.max(1, imgWidth), inlineMaxH / Math.max(1, imgHeight))
  const targetMinScale = imgWidth < 460 && imgHeight < 280
    ? Math.min(2.2, maxScale)
    : Math.min(1.35, maxScale)
  const scale = Math.min(targetMinScale, maxScale)
  const finalW = Math.max(240, Math.round(imgWidth * scale))
  const finalH = Math.max(140, Math.round(imgHeight * scale))
  const finalY = Math.max(inlineStartY, maxElementClearY)
  return {
    x: startX,
    y: finalY,
    width: finalW,
    height: finalH,
    dockedRight: false,
    titleBottomY,
  }
}
