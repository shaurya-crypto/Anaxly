'use client'

import React, { useRef } from 'react'

/**
 * Isometric single-stroke Hairline examination nib & shield emblem that tracks the pointer cleanly.
 */
export function ExamHairlineEmblem({
  size = 44,
  active = false,
  className = '',
}: {
  size?: number
  active?: boolean
  className?: string
}) {
  const ref = useRef<SVGSVGElement | null>(null)

  const handleMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const el = ref.current
    if (!el || e.pointerType !== 'mouse') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const rect = el.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 14
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 14
    el.style.transform = `perspective(320px) rotateX(${(-ny).toFixed(1)}deg) rotateY(${nx.toFixed(1)}deg)`
  }

  const handleLeave = () => {
    if (ref.current) ref.current.style.transform = ''
  }

  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`exam-hairline-emblem ${className}`}
    >
      {/* Isometric examination sheet silhouette */}
      <path
        d="M32 7 L54 19 V44 L32 56 L10 44 V19 Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Isometric page crease */}
      <path
        d="M10 19 L32 31 L54 19 M32 31 V56"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.62"
      />
      {/* Highlighted isometric caliper / verification nib */}
      <path
        d="M23 22 L32 16 L41 22 L32 39 Z"
        stroke={active ? 'var(--exam-sage, #15704A)' : 'var(--exam-accent, #162A3E)'}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="32"
        cy="25"
        r="2.1"
        fill={active ? 'var(--exam-sage, #15704A)' : 'var(--exam-accent, #162A3E)'}
      />
    </svg>
  )
}
