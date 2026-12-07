'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'

/**
 * 30° Axonometric Hairline Figure — Study Token Vault & Live Chalkboard Credit Stack.
 * Follows @lucasmarkes/hairline single-stroke line discipline on archival vellum.
 */
export function HairlineTokenVaultFigure({ activeTokens = 20 }: { activeTokens?: number | null }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const prefersReducedMotion = useReducedMotion()
  const [target, setTarget] = useState({ x: 0, y: 0 })
  const [spring, setSpring] = useState({ x: 0, y: 0 })

  useEffect(() => {
    if (prefersReducedMotion) return
    let rafId = 0
    const tick = () => {
      setSpring((prev) => ({
        x: prev.x + (target.x - prev.x) * 0.14,
        y: prev.y + (target.y - prev.y) * 0.14,
      }))
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [target, prefersReducedMotion])

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const nx = (e.clientX - rect.left) / rect.width - 0.5
    const ny = (e.clientY - rect.top) / rect.height - 0.5
    setTarget({ x: nx * 16, y: ny * 14 })
  }

  const resetPointer = () => setTarget({ x: 0, y: 0 })

  const shiftX = prefersReducedMotion ? 0 : spring.x
  const shiftY = prefersReducedMotion ? 0 : spring.y

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetPointer}
      className="relative w-full select-none"
      aria-label={`Axonometric drafting diagram showing ${activeTokens ?? 20} study tokens`}
    >
      <svg
        viewBox="0 0 420 250"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-auto w-full"
      >
        {/* Axonometric dot-grid backing */}
        <g stroke="#D9D3C4" strokeWidth="1" opacity="0.75">
          <line x1="36" y1="184" x2="384" y2="184" strokeDasharray="3 5" />
          <line x1="60" y1="212" x2="360" y2="212" strokeDasharray="3 5" />
          <path d="M 70 220 L 210 138 L 350 220" />
          <path d="M 118 220 L 210 166 L 302 220" />
        </g>

        {/* Left element: Axonometric Chalkboard Slab */}
        <g transform={`translate(${shiftX * 0.25}, ${shiftY * 0.2})`}>
          <path
            d="M 52 152 L 154 204 L 246 154 L 144 102 Z"
            fill="#EAE4D5"
            stroke="#C9C1AE"
            strokeWidth="1.2"
          />
          <path
            d="M 52 144 L 154 196 L 246 146 L 144 94 Z"
            fill="#173227"
            stroke="#1F3852"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M 52 144 L 52 152 L 154 204 L 154 196 Z"
            fill="#0F231B"
            stroke="#1F3852"
            strokeWidth="1.25"
          />
          <path
            d="M 154 196 L 154 204 L 246 154 L 246 146 Z"
            fill="#1D3E31"
            stroke="#1F3852"
            strokeWidth="1.25"
          />
          {/* Live vector curve traced on mini board */}
          <path
            d="M 92 144 Q 138 118, 162 142 T 212 138"
            stroke="#FBF9F4"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle cx="162" cy="142" r="3" fill="#B45309" stroke="#FBF9F4" strokeWidth="1" />
        </g>

        {/* Center-Right element: Stacked Brass Study Tokens */}
        <g transform={`translate(${-shiftX * 0.35}, ${shiftY * 0.3})`}>
          {/* Base shadow ellipse */}
          <ellipse cx="294" cy="178" rx="54" ry="20" fill="#E3DDD0" opacity="0.7" />

          {/* Stacked cylinders */}
          {[0, 14, 28, 42].map((dy, idx) => {
            const cy = 166 - dy
            const isTop = idx === 3
            return (
              <g key={dy}>
                <path
                  d={`M 250 ${cy} L 250 ${cy + 10} A 44 16 0 0 0 338 ${cy + 10} L 338 ${cy}`}
                  fill={isTop ? '#D97706' : '#F3EBDC'}
                  stroke="#1F3852"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <ellipse
                  cx="294"
                  cy={cy}
                  rx="44"
                  ry="16"
                  fill={isTop ? '#FEF3C7' : '#FAF8F3'}
                  stroke="#1F3852"
                  strokeWidth="1.65"
                />
              </g>
            )
          })}

          {/* Inner minted coin crest on top token */}
          <ellipse
            cx="294"
            cy="124"
            rx="30"
            ry="10.5"
            fill="none"
            stroke="#B45309"
            strokeWidth="1.25"
            strokeDasharray="3 2"
          />
          <circle cx="294" cy="124" r="3.5" fill="#1F3852" />

          {/* Floating top token hovering dynamically with pointer */}
          <g transform={`translate(${shiftX * 0.45}, ${shiftY * 0.45 - 26})`}>
            <path
              d="M 258 118 L 258 126 A 36 13 0 0 0 330 126 L 330 118"
              fill="#B45309"
              stroke="#1F3852"
              strokeWidth="1.5"
            />
            <ellipse
              cx="294"
              cy="118"
              rx="36"
              ry="13"
              fill="#FAF8F3"
              stroke="#1F3852"
              strokeWidth="1.75"
            />
            <path d="M 284 118 L 304 118 M 294 113 L 294 123" stroke="#2E6347" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </g>

        {/* Top-Right Isometric Compass Scale */}
        <g transform={`translate(${shiftX * 0.15}, ${-shiftY * 0.15})`} stroke="#1F3852" strokeWidth="1.35">
          <circle cx="348" cy="52" r="14" fill="#FAF8F3" />
          <line x1="348" y1="34" x2="348" y2="70" stroke="#94A3B8" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="330" y1="52" x2="366" y2="52" stroke="#94A3B8" strokeWidth="1" strokeDasharray="2 2" />
          <circle cx="348" cy="52" r="3.5" fill="#2E6347" stroke="none" />
        </g>
      </svg>
    </div>
  )
}
