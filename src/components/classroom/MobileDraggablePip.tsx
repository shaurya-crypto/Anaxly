'use client'

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface PipPoint {
  x: number
  y: number
}

export interface PipSize {
  width: number
  height: number
}

export interface PipRatio {
  rx: number
  ry: number
}

export const PIP_MARGIN_PX = 8
export const MOBILE_PIP_STORAGE_KEY = 'anaxly_mobile_tutor_pip_pos_v1'

function finiteOr(val: number, fallback: number): number {
  return Number.isFinite(val) ? val : fallback
}

function clampUnit(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.min(1, Math.max(0, val))
}

/**
 * Clamps a floating tile coordinate strictly inside its container bounds.
 * Guarantees finite non-negative coordinates even for zero/tiny containers or corrupt inputs.
 */
export function clampPipPosition(
  pos: PipPoint,
  bounds: PipSize,
  size: PipSize,
  margin: number = PIP_MARGIN_PX
): PipPoint {
  const safeMargin = Math.max(0, finiteOr(margin, PIP_MARGIN_PX))
  const safeBoundsW = Math.max(0, finiteOr(bounds.width, 0))
  const safeBoundsH = Math.max(0, finiteOr(bounds.height, 0))
  const safeSizeW = Math.max(0, finiteOr(size.width, 0))
  const safeSizeH = Math.max(0, finiteOr(size.height, 0))

  const minX = safeMargin
  const minY = safeMargin
  const maxX = Math.max(minX, safeBoundsW - safeSizeW - safeMargin)
  const maxY = Math.max(minY, safeBoundsH - safeSizeH - safeMargin)

  const x = finiteOr(pos.x, maxX)
  const y = finiteOr(pos.y, minY)

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x))),
    y: Math.round(Math.min(maxY, Math.max(minY, y))),
  }
}

export function getDefaultPipPosition(
  bounds: PipSize,
  size: PipSize,
  margin: number = PIP_MARGIN_PX
): PipPoint {
  const safeMargin = Math.max(0, finiteOr(margin, PIP_MARGIN_PX))
  return clampPipPosition(
    {
      x: finiteOr(bounds.width, 0) - finiteOr(size.width, 0) - safeMargin,
      y: safeMargin,
    },
    bounds,
    size,
    safeMargin
  )
}

export function pipPositionToRatio(
  pos: PipPoint,
  bounds: PipSize,
  size: PipSize,
  margin: number = PIP_MARGIN_PX
): PipRatio {
  const safeMargin = Math.max(0, finiteOr(margin, PIP_MARGIN_PX))
  const clamped = clampPipPosition(pos, bounds, size, safeMargin)
  const availX = Math.max(0, finiteOr(bounds.width, 0) - finiteOr(size.width, 0) - safeMargin * 2)
  const availY = Math.max(0, finiteOr(bounds.height, 0) - finiteOr(size.height, 0) - safeMargin * 2)

  return {
    rx: availX > 0 ? clampUnit((clamped.x - safeMargin) / availX) : 1,
    ry: availY > 0 ? clampUnit((clamped.y - safeMargin) / availY) : 0,
  }
}

export function ratioToPipPosition(
  ratio: PipRatio,
  bounds: PipSize,
  size: PipSize,
  margin: number = PIP_MARGIN_PX
): PipPoint {
  const safeMargin = Math.max(0, finiteOr(margin, PIP_MARGIN_PX))
  const availX = Math.max(0, finiteOr(bounds.width, 0) - finiteOr(size.width, 0) - safeMargin * 2)
  const availY = Math.max(0, finiteOr(bounds.height, 0) - finiteOr(size.height, 0) - safeMargin * 2)

  return clampPipPosition(
    {
      x: safeMargin + clampUnit(ratio.rx) * availX,
      y: safeMargin + clampUnit(ratio.ry) * availY,
    },
    bounds,
    size,
    safeMargin
  )
}

export function parseStoredPipRatio(raw: string | null | undefined): PipRatio | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.rx !== 'number' ||
      typeof parsed.ry !== 'number' ||
      !Number.isFinite(parsed.rx) ||
      !Number.isFinite(parsed.ry)
    ) {
      return null
    }
    if (parsed.rx < 0 || parsed.rx > 1 || parsed.ry < 0 || parsed.ry > 1) {
      return null
    }
    return { rx: parsed.rx, ry: parsed.ry }
  } catch {
    return null
  }
}

export function applyKeyboardPipNudge(
  pos: PipPoint,
  key: string,
  step: number,
  bounds: PipSize,
  size: PipSize,
  margin: number = PIP_MARGIN_PX
): PipPoint | null {
  const safeStep = Math.max(1, finiteOr(step, 24))
  switch (key) {
    case 'ArrowLeft':
      return clampPipPosition({ x: pos.x - safeStep, y: pos.y }, bounds, size, margin)
    case 'ArrowRight':
      return clampPipPosition({ x: pos.x + safeStep, y: pos.y }, bounds, size, margin)
    case 'ArrowUp':
      return clampPipPosition({ x: pos.x, y: pos.y - safeStep }, bounds, size, margin)
    case 'ArrowDown':
      return clampPipPosition({ x: pos.x, y: pos.y + safeStep }, bounds, size, margin)
    case 'Home':
      return getDefaultPipPosition(bounds, size, margin)
    default:
      return null
  }
}

function readStoredRatio(storageKey: string): PipRatio | null {
  if (typeof window === 'undefined') return null
  try {
    return parseStoredPipRatio(window.localStorage.getItem(storageKey))
  } catch {
    return null
  }
}

function writeStoredRatio(storageKey: string, ratio: PipRatio): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ratio))
  } catch {
    // Ignore storage quota/private browsing failures
  }
}

interface MobileDraggablePipProps {
  children: React.ReactNode
  storageKey?: string
  margin?: number
  className?: string
  ariaLabel?: string
}

/**
 * Touch- and pointer-friendly draggable camera stack bounded to its parent container.
 * Uses GPU-composited translate3d, multi-touch pointer locking, ResizeObserver re-clamping,
 * localStorage normalized-ratio persistence, and arrow-key accessibility.
 */
export function MobileDraggablePip({
  children,
  storageKey = MOBILE_PIP_STORAGE_KEY,
  margin = PIP_MARGIN_PX,
  className = '',
  ariaLabel = 'Tutor camera tile. Drag or use arrow keys to move.',
}: MobileDraggablePipProps) {
  const pipRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<PipPoint | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const positionRef = useRef<PipPoint | null>(null)
  const ratioRef = useRef<PipRatio | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null)
  const boundsRef = useRef<PipSize>({ width: 0, height: 0 })
  const sizeRef = useRef<PipSize>({ width: 0, height: 0 })

  const commitPosition = useCallback((next: PipPoint, persist: boolean, updateRatio: boolean = true) => {
    positionRef.current = next
    setPosition(next)
    if (updateRatio && boundsRef.current.width > 0 && boundsRef.current.height > 0) {
      const ratio = pipPositionToRatio(next, boundsRef.current, sizeRef.current, margin)
      ratioRef.current = ratio
      if (persist) {
        writeStoredRatio(storageKey, ratio)
      }
    }
  }, [margin, storageKey])

  const measureAndClamp = useCallback((forceUseRatio: boolean) => {
    const node = pipRef.current
    const parent = node?.parentElement
    if (!node || !parent) return

    const parentRect = parent.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    if (parentRect.width <= 0 || parentRect.height <= 0) return

    boundsRef.current = { width: parentRect.width, height: parentRect.height }
    sizeRef.current = { width: nodeRect.width, height: nodeRect.height }

    if (forceUseRatio && ratioRef.current) {
      // Preserve stored ratio across temporary tight viewports (e.g. mobile landscape keyboard)
      commitPosition(ratioToPipPosition(ratioRef.current, boundsRef.current, sizeRef.current, margin), false, false)
    } else if (positionRef.current) {
      commitPosition(clampPipPosition(positionRef.current, boundsRef.current, sizeRef.current, margin), false, false)
    } else {
      const stored = ratioRef.current ?? readStoredRatio(storageKey)
      const initial = stored
        ? ratioToPipPosition(stored, boundsRef.current, sizeRef.current, margin)
        : getDefaultPipPosition(boundsRef.current, sizeRef.current, margin)
      ratioRef.current = stored ?? pipPositionToRatio(initial, boundsRef.current, sizeRef.current, margin)
      commitPosition(initial, false, false)
    }
  }, [commitPosition, margin, storageKey])

  useLayoutEffect(() => {
    measureAndClamp(false)
  }, [measureAndClamp])

  useEffect(() => {
    const node = pipRef.current
    const parent = node?.parentElement
    if (!node || !parent) return

    if (typeof ResizeObserver === 'undefined') {
      const onResize = () => measureAndClamp(true)
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    }

    let lastParentW = parent.getBoundingClientRect().width
    let lastParentH = parent.getBoundingClientRect().height
    const ro = new ResizeObserver(() => {
      const pRect = parent.getBoundingClientRect()
      const parentResized = Math.abs(pRect.width - lastParentW) > 1 || Math.abs(pRect.height - lastParentH) > 1
      lastParentW = pRect.width
      lastParentH = pRect.height
      if (activePointerIdRef.current !== null) return
      measureAndClamp(parentResized)
    })
    ro.observe(parent)
    ro.observe(node)
    return () => ro.disconnect()
  }, [measureAndClamp])

  const endDrag = useCallback((pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== pointerId) return
    const node = pipRef.current
    const activeId = activePointerIdRef.current
    if (node && activeId !== null) {
      try {
        if (node.hasPointerCapture?.(activeId)) {
          node.releasePointerCapture(activeId)
        }
      } catch {
        // Ignore stale pointer release errors
      }
    }
    const hadDrag = activePointerIdRef.current !== null
    activePointerIdRef.current = null
    dragOriginRef.current = null
    setIsDragging(false)
    if (hadDrag && positionRef.current) {
      commitPosition(positionRef.current, true)
    }
  }, [commitPosition])

  useEffect(() => {
    const handleBlur = () => endDrag()
    window.addEventListener('blur', handleBlur)
    return () => window.removeEventListener('blur', handleBlur)
  }, [endDrag])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (activePointerIdRef.current !== null) return

    const node = pipRef.current
    const parent = node?.parentElement
    if (!node || !parent) return

    const parentRect = parent.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    boundsRef.current = { width: parentRect.width, height: parentRect.height }
    sizeRef.current = { width: nodeRect.width, height: nodeRect.height }

    const current =
      positionRef.current ??
      clampPipPosition(
        { x: nodeRect.left - parentRect.left, y: nodeRect.top - parentRect.top },
        boundsRef.current,
        sizeRef.current,
        margin
      )

    positionRef.current = current
    activePointerIdRef.current = e.pointerId
    dragOriginRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: current.x,
      startY: current.y,
    }
    setIsDragging(true)
    e.stopPropagation()
    try {
      node.setPointerCapture?.(e.pointerId)
    } catch {
      // Ignore synthetic events without pointer capture support
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !dragOriginRef.current) return
    e.preventDefault()
    e.stopPropagation()

    const { pointerX, pointerY, startX, startY } = dragOriginRef.current
    const next = clampPipPosition(
      {
        x: startX + (e.clientX - pointerX),
        y: startY + (e.clientY - pointerY),
      },
      boundsRef.current,
      sizeRef.current,
      margin
    )
    commitPosition(next, false)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    endDrag(e.pointerId)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!positionRef.current) {
      measureAndClamp(false)
    }
    const base = positionRef.current ?? getDefaultPipPosition(boundsRef.current, sizeRef.current, margin)
    const step = e.shiftKey ? 48 : 24
    const next = applyKeyboardPipNudge(base, e.key, step, boundsRef.current, sizeRef.current, margin)
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    commitPosition(next, true)
  }

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const reset = getDefaultPipPosition(boundsRef.current, sizeRef.current, margin)
    commitPosition(reset, true)
  }

  return (
    <div
      ref={pipRef}
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-grabbed={isDragging}
      data-testid="mobile-tutor-pip"
      data-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
      style={
        position
          ? {
              transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
              willChange: isDragging ? 'transform' : undefined,
            }
          : undefined
      }
      className={`group absolute z-40 flex touch-none select-none flex-col gap-2 rounded-2xl transition-[box-shadow,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 md:hidden ${
        position ? 'left-0 top-0' : 'right-2 top-2'
      } ${isDragging ? 'cursor-grabbing opacity-95 shadow-2xl ring-2 ring-white/50' : 'cursor-grab'} ${className}`}
    >
      {/* Subtle drag handle indicator on top edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none mx-auto flex h-2.5 w-8 -mb-1 items-center justify-center rounded-full bg-[#202124]/70 backdrop-blur-sm"
      >
        <span className="h-0.5 w-4 rounded-full bg-white/60" />
      </div>
      {children}
    </div>
  )
}
