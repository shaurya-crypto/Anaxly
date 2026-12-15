'use client'

import { useEffect, useRef } from 'react'

export function LineField() {
  const a = useRef<HTMLDivElement>(null)
  const b = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    const sync = () => {
      raf = 0
      const y = window.scrollY
      if (a.current) a.current.style.transform = `translateY(${(-y * 0.08).toFixed(1)}px)`
      if (b.current) b.current.style.transform = `translateY(${(y * 0.05).toFixed(1)}px)`
    }
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(sync)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (raf) window.cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div className="wl-linefield" aria-hidden="true">
      <div ref={a} className="wl-lines wl-lines-a" />
      <div ref={b} className="wl-lines wl-lines-b" />
    </div>
  )
}
