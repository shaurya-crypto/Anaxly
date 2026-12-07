'use client'

import React, { useEffect, useRef } from 'react'
import { ConnectionState, TranscriptItem } from '@/types/liveSession'
import { LiveAvatarConfig } from '@/services/geminiWebSocket'
import type { TalkingHeadAvatarController } from '@/services/talkingHeadAvatarService'

export type AvatarProvider = 'talkinghead' | 'google'

// Temporarily paused in live classes: render lightweight "A" tutor badge without initializing 3D WebGL/GLB assets
export const AVATAR_PAUSED_IN_CLASS = true

interface ClassroomAvatarProps {
  state: ConnectionState
  teacherVolume?: number
  userVolume?: number
  teacherVolumeRef?: React.RefObject<number>
  userVolumeRef?: React.RefObject<number>
  isMuted: boolean
  latestTranscript?: TranscriptItem | null
  latestVideoFrame?: string | null
  videoMimeType?: string
  onCustomAvatarChange?: (avatarConfig: LiveAvatarConfig | null) => void
  onAvatarControllerReady?: (controller: TalkingHeadAvatarController | null) => void
  preferredProvider?: AvatarProvider
  voiceName?: string | null
  isAvatarEnabled?: boolean
  className?: string
}

export function ClassroomAvatar({
  state,
  teacherVolume = 0,
  userVolume = 0,
  teacherVolumeRef,
  userVolumeRef,
  isMuted,
  onCustomAvatarChange,
  onAvatarControllerReady,
  className = '',
}: ClassroomAvatarProps) {
  const ringRef = useRef<HTMLDivElement | null>(null)

  const isSpeaking = state === 'TEACHER_SPEAKING'
  const isListening = state === 'LISTENING' || (state === 'CONNECTING' && !isMuted)

  const onCustomAvatarChangeRef = useRef(onCustomAvatarChange)
  onCustomAvatarChangeRef.current = onCustomAvatarChange

  const onAvatarControllerReadyRef = useRef(onAvatarControllerReady)
  onAvatarControllerReadyRef.current = onAvatarControllerReady

  useEffect(() => {
    onCustomAvatarChangeRef.current?.(null)
    onAvatarControllerReadyRef.current?.(null)
  }, [])

  // Lightweight 60fps speaking/listening pulse ring around "A" badge
  useEffect(() => {
    let rafId: number
    const updateLoop = () => {
      const tVol = teacherVolumeRef?.current ?? teacherVolume
      const uVol = userVolumeRef?.current ?? userVolume
      const activeVol = isSpeaking ? tVol : isListening ? uVol : 0
      const scale = 1 + activeVol * 0.08

      if (ringRef.current) {
        if (isSpeaking) {
          ringRef.current.style.boxShadow = `0 0 0 ${2 + tVol * 6}px rgba(245,158,11,0.45)`
          ringRef.current.style.transform = `scale(${scale})`
        } else if (isListening) {
          ringRef.current.style.boxShadow = `0 0 0 ${2 + uVol * 4}px rgba(16,185,129,0.35)`
          ringRef.current.style.transform = `scale(${scale})`
        } else {
          ringRef.current.style.boxShadow = 'none'
          ringRef.current.style.transform = 'scale(1)'
        }
      }
      rafId = requestAnimationFrame(updateLoop)
    }

    rafId = requestAnimationFrame(updateLoop)
    return () => cancelAnimationFrame(rafId)
  }, [isSpeaking, isListening, teacherVolume, userVolume, teacherVolumeRef, userVolumeRef])

  return (
    <div className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#3C4043] select-none ${className}`}>
      <div
        ref={ringRef}
        className={`flex h-14 w-14 items-center justify-center rounded-full bg-[#5F6368] text-xl font-medium text-white transition-transform duration-150 sm:h-16 sm:w-16 ${
          isSpeaking
            ? 'ring-2 ring-amber-400/90'
            : isListening
              ? 'ring-2 ring-emerald-400/80'
              : 'ring-1 ring-white/15'
        }`}
        aria-label="AI Tutor Avatar"
      >
        A
      </div>
    </div>
  )
}
