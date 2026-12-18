'use client'

import React, { useEffect, useState, useRef } from 'react'
import { cleanChalkboardTypography, stripBracketDirectives, stripSpeechControlArtifacts } from './chalkboardTypography'

export interface ActiveHighlight {
  text: string
  color?: string
  timestamp: number
}

interface LiveChalkSubtitleStreamerProps {
  latestTranscript?: string
  latestTranscriptSender?: 'user' | 'teacher'
  isTeacherSpeaking?: boolean
  activeHighlight?: ActiveHighlight | null
  captionsOn?: boolean
}

/**
 * YouTube-style live Closed Captions (CC) bar anchored above the bottom control bar.
 * Displays crisp translucent high-contrast rolling captions (up to 2 lines) synchronized
 * cleanly with live tutor and student speech.
 */
export const LiveChalkSubtitleStreamer: React.FC<LiveChalkSubtitleStreamerProps> = ({
  latestTranscript = '',
  latestTranscriptSender = 'teacher',
  isTeacherSpeaking = false,
  activeHighlight = null,
  captionsOn = true,
}) => {
  const [displayedWords, setDisplayedWords] = useState<string[]>([])
  const [statusNotice, setStatusNotice] = useState<string | null>(null)
  const [isVisible, setIsVisible] = useState(false)
  const fadeTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const noticeTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastTextRef = useRef<string>('')
  const prevCaptionsOnRef = useRef<boolean>(captionsOn)

  const rawClean = stripSpeechControlArtifacts(
    stripBracketDirectives(latestTranscript)
      .replace(/\[[A-Z_]+(?::\s*[^\]]+)?\]/gi, '')
      .replace(/(?:write_chalkboard|write_board|highlight_text|highlight_word|highlight_sentence|plot_mathematical_graph|render_svg_diagram)\s*\([^)]*\)/gi, '')
  )
    .replace(/\s+/g, ' ')
    .trim()
  const clean = cleanChalkboardTypography(rawClean)

  useEffect(() => {
    const wasOn = prevCaptionsOnRef.current
    prevCaptionsOnRef.current = captionsOn
    if (!captionsOn) {
      setStatusNotice(null)
      return
    }
    if (!wasOn && captionsOn) {
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current)
      if (displayedWords.length > 0) {
        setIsVisible(true)
        fadeTimeoutRef.current = setTimeout(() => setIsVisible(false), 6000)
      } else {
        setStatusNotice('Captions turned on')
        setIsVisible(true)
        if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current)
        noticeTimeoutRef.current = setTimeout(() => {
          setStatusNotice(null)
          setIsVisible(false)
        }, 2400)
      }
    }
  }, [captionsOn, displayedWords.length])

  useEffect(() => {
    if (!clean) return

    if (clean !== lastTextRef.current) {
      lastTextRef.current = clean
      const words = clean.split(/\s+/).filter(Boolean)
      const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640
      const recentWords = words.slice(isNarrow ? -16 : -22)
      setDisplayedWords(recentWords)
      setStatusNotice(null)
      setIsVisible(true)

      if (fadeTimeoutRef.current) {
        clearTimeout(fadeTimeoutRef.current)
      }
      fadeTimeoutRef.current = setTimeout(() => {
        setIsVisible(false)
      }, 6000)
    }
  }, [clean])

  useEffect(() => {
    if (!isTeacherSpeaking && isVisible && !statusNotice) {
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current)
      fadeTimeoutRef.current = setTimeout(() => {
        setIsVisible(false)
      }, 6000)
    }
  }, [isTeacherSpeaking, isVisible, statusNotice])

  useEffect(() => {
    return () => {
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current)
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current)
    }
  }, [])

  const isWordHighlighted = (word: string): boolean => {
    if (!activeHighlight || !activeHighlight.text) return false
    const elapsed = Date.now() - activeHighlight.timestamp
    if (elapsed > 4500) return false

    const stripEdgePunct = (w: string) =>
      w
        .toLowerCase()
        .replace(/^[.,!?;:'"()[\]{}]+|[.,!?;:'"()[\]{}]+$/g, '')
    const cleanWord = stripEdgePunct(cleanChalkboardTypography(word))
    if (!cleanWord) return false

    const target = cleanChalkboardTypography(activeHighlight.text).toLowerCase()
    const targetWords = target.split(/\s+/).map(stripEdgePunct).filter(Boolean)
    if (cleanWord.length < 2 && !/[√²³¹⁰⁴⁵⁶⁷⁸⁹₀-₉πθ]/u.test(cleanWord)) {
      return targetWords.includes(cleanWord)
    }
    return targetWords.includes(cleanWord) || (cleanWord.length > 3 && target.includes(cleanWord))
  }

  const getHighlightClasses = (color?: string): string => {
    switch ((color || 'amber').toLowerCase()) {
      case 'yellow':
        return 'inline rounded bg-yellow-400/25 px-1 font-semibold text-[#FDE047] ring-1 ring-yellow-300/40'
      case 'cyan':
        return 'inline rounded bg-cyan-400/25 px-1 font-semibold text-[#67E8F9] ring-1 ring-cyan-300/40'
      case 'botanical':
        return 'inline rounded bg-emerald-400/25 px-1 font-semibold text-[#6EE7B7] ring-1 ring-emerald-300/40'
      case 'coral':
        return 'inline rounded bg-rose-400/25 px-1 font-semibold text-[#FDA4AF] ring-1 ring-rose-300/40'
      case 'amber':
      default:
        return 'inline rounded bg-amber-400/25 px-1 font-semibold text-[#FCD34D] ring-1 ring-amber-300/40'
    }
  }

  if (!captionsOn) return null

  const hasCaptionText = displayedWords.length > 0

  return (
    <>
      {isVisible && (hasCaptionText || statusNotice) && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Live captions"
          className="pointer-events-none absolute bottom-4 left-1/2 z-30 w-fit max-w-[92%] -translate-x-1/2 select-none sm:max-w-[720px] transition-opacity duration-200"
        >
          <div className="rounded-md bg-black/80 px-3.5 py-2 text-center text-white shadow-[0_4px_16px_rgba(0,0,0,0.35)] backdrop-blur-[2px]">
            {statusNotice && !hasCaptionText ? (
              <p className="text-[13px] sm:text-[14px] font-medium tracking-[0.01em] text-white/90">
                {statusNotice}
              </p>
            ) : (
              <p className="text-[13.5px] sm:text-[15.5px] font-medium leading-[1.42] tracking-[0.01em] text-white break-words">
                {latestTranscriptSender === 'user' && (
                  <span className="mr-1.5 font-semibold text-[#8AB4F8]">You:</span>
                )}
                {displayedWords.map((word, idx) => {
                  const isHighlighted = isWordHighlighted(word)
                  return (
                    <React.Fragment key={`${word}-${idx}`}>
                      <span
                        className={
                          isHighlighted
                            ? getHighlightClasses(activeHighlight?.color)
                            : 'inline'
                        }
                      >
                        {word}
                      </span>
                      {idx < displayedWords.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  )
                })}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  )
}
