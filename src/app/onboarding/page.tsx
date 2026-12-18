'use client'

export const dynamic = 'force-dynamic'

import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'motion/react'
import { createClient } from '@/utils/supabase/client'
import { SobiVectorBot } from '@/components/mascot/SobiVectorBot'
import { completeOnboardingAction, Phase4OnboardingData } from './actions'
import { getLanguageVoiceConfig } from '@/lib/voiceAndLanguageConfig'
import { cdnAssetUrl } from '@/lib/cdnUrl'
import { AnimatedSelect } from '@/components/ui/AnimatedSelect'
import { SENIOR_SECONDARY_STREAMS, isSeniorSecondaryClass, getStreamOption } from '@/lib/streams'
import {
  ArrowLeft,
  ArrowRight,
  Volume2,
  VolumeX,
  Loader2,
  Info,
  Mic,
  Square,
  Check,
  Sparkles,
  Lock,
} from 'lucide-react'

// Sparkle Icon matching Aristotle's selection option styling
function SparkleStar({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="sparkle-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="60%" stopColor="#255D88" />
          <stop offset="100%" stopColor="#1F3852" />
        </linearGradient>
      </defs>
      <path
        d="M12 2C12 7.5 16.5 12 22 12C16.5 12 12 16.5 12 22C12 16.5 7.5 12 2 12C7.5 12 12 7.5 12 2Z"
        fill="url(#sparkle-grad)"
      />
      <circle cx="18" cy="6" r="1.5" fill="#60A5FA" />
      <circle cx="6" cy="18" r="1.2" fill="#93C5FD" />
    </svg>
  )
}

interface QuestionConfig {
  id: string
  title: string
  subtitle?: string
  sobiExpression: string
  type: 'text' | 'select' | 'voice_selection'
  placeholder?: string
  options?: { value: string; label: string; disabled?: boolean; badge?: string }[]
  audioFile: string
}

// Streamlined 6-step curriculum onboarding questions
const QUESTIONS: QuestionConfig[] = [
  {
    id: 'fullName',
    title: "What's your name?",
    subtitle: 'Let Sobi know who they are pair-learning with',
    sobiExpression: 'joyful-wide',
    type: 'text',
    placeholder: 'Type your name...',
    audioFile: cdnAssetUrl('/q2_name.wav'),
  },
  {
    id: 'classLevel',
    title: 'What grade are you in?',
    subtitle: 'Loads your authentic board syllabus for Classes 9 to 12',
    sobiExpression: 'small-attentive',
    type: 'select',
    audioFile: cdnAssetUrl('/q4_class.wav'),
    options: [
      { value: 'Class 9', label: '9th grade' },
      { value: 'Class 10', label: '10th grade' },
      { value: 'Class 11', label: '11th grade' },
      { value: 'Class 12', label: '12th grade' },
    ],
  },
  {
    id: 'targetBoard',
    title: 'Which educational board are you studying under?',
    subtitle: 'Selects authentic curriculum format, definitions, and grading rubrics',
    sobiExpression: 'attentive-left',
    type: 'select',
    audioFile: cdnAssetUrl('/q5_board.wav'),
    options: [
      { value: 'CBSE', label: 'CBSE (NCERT & Competency-Based Application)' },
      { value: 'ICSE', label: 'ICSE / ISC (Concise Formulations & Deep Precision)' },
      { value: 'IB', label: 'IB (International Baccalaureate)' },
    ],
  },
  {
    id: 'preferredLanguage',
    title: 'Which language do you prefer for your AI tutor?',
    subtitle: 'Language of talking & spoken conversation during class',
    sobiExpression: 'attentive-left',
    type: 'select',
    audioFile: cdnAssetUrl('/q0_language.wav'),
    options: [
      { value: 'English', label: 'English (Academic & Conversational English)' },
      { value: 'Hinglish', label: 'Hinglish (Conversational English + Hindi)' },
      { value: 'Hindi', label: 'Hindi (हिंदी — Conversational Hindi)' },
      { value: 'Spanish', label: 'Spanish (Español)' },
      { value: 'French', label: 'French (Français)' },
      { value: 'German', label: 'German (Deutsch)' },
    ],
  },
  {
    id: 'learningPace',
    title: 'How fast do you usually understand new concepts?',
    subtitle: 'Determines pause frequencies and question checkpoints',
    sobiExpression: 'curious-left',
    type: 'select',
    audioFile: cdnAssetUrl('/q7_pace.wav'),
    options: [
      { value: 'fast_and_curious', label: 'Fast & curious — give me challenging problems quickly' },
      { value: 'steady_and_balanced', label: 'Steady & balanced — balance concepts with step-by-step examples' },
      { value: 'slow_deep_intuitive', label: 'Deep & intuitive — slow down with real-world analogies first' },
    ],
  },
  {
    id: 'preferredVoice',
    title: "Pick your AI tutor's voice persona",
    subtitle: 'Choose a studio voice persona or clone a parent voice',
    sobiExpression: 'attentive-left',
    type: 'voice_selection',
    audioFile: cdnAssetUrl('/q10_voice.wav'),
    options: [
      { value: 'Sola', label: 'Sola — Warm, relaxed, natural educational tutor (Recommended Default)' },
      { value: 'Charon', label: 'Charon — Realistic, calm, authoritative male mentor' },
      { value: 'Puck', label: 'Puck — Upbeat, lively, energetic male voice' },
      { value: 'Fenrir', label: 'Fenrir — Confident, energetic, and direct male voice' },
      { value: 'Leda', label: 'Leda — Warm, youthful, natural tone' },
      { value: 'Aoede', label: 'Aoede — Breezy, relaxed, and methodical mentor' },
      { value: 'Kore', label: 'Kore — Crisp, attentive, and academically clear' },
    ],
  },
]

export default function OnboardingPage() {
  const router = useRouter()

  // Form State
  const [currentStep, setCurrentStep] = useState(0)
  const [answers, setAnswers] = useState<Record<string, any>>({
    fullName: '',
    classLevel: 'Class 10',
    stream: '',
    targetBoard: 'CBSE',
    preferredLanguage: 'English',
    learningPace: 'steady_and_balanced',
    preferredVoice: 'Sola',
    customVoiceKey: null,
  })

  const [reactionExpression, setReactionExpression] = useState<string | undefined>(undefined)
  const [hoverExpression, setHoverExpression] = useState<string | undefined>(undefined)
  const [textInputValue, setTextInputValue] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [ingestedClasses, setIngestedClasses] = useState<string[]>(['Class 9', 'Class 10', 'Class 11', 'Class 12'])
  const [lockedClassLevel, setLockedClassLevel] = useState<string | null>(null)
  const [classWarningMessage, setClassWarningMessage] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const textInputRef = useRef<HTMLInputElement | null>(null)

  // Parent Voice Cloning State (Google Voice Replication requires 24kHz mono WAV sample + spoken consent phrase)
  const CONSENT_PHRASE =
    'I am the owner of this voice and I consent to Google using this voice to create a synthetic voice model.'
  const [recordingTarget, setRecordingTarget] = useState<'sample' | 'consent' | null>(null)
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null)
  const [recordedBase64, setRecordedBase64] = useState<string | null>(null)
  const [consentAudioUrl, setConsentAudioUrl] = useState<string | null>(null)
  const [consentBase64, setConsentBase64] = useState<string | null>(null)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [parentConsent, setParentConsent] = useState(false)
  const [isCloningVoice, setIsCloningVoice] = useState(false)
  const [clonedVoiceKey, setClonedVoiceKey] = useState<string | null>(null)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const isRecording = recordingTarget !== null
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const recordingTimerRef = useRef<any>(null)

  const currentQ = QUESTIONS[currentStep]
  const progressPercent = Math.round(((currentStep + 1) / QUESTIONS.length) * 100)

  // Query database for authentic ingested classes & waitlist entitlement lock
  useEffect(() => {
    let lockedFromWaitlist: string | null = null
    async function loadWaitlistEntitlement() {
      try {
        const res = await fetch('/api/waitlist/entitlement')
        if (!res.ok) return
        const data = await res.json()
        const locked = data?.entitlement?.lockedClassLevel
        if (locked) {
          lockedFromWaitlist = locked
          setLockedClassLevel(locked)
          setAnswers((prev) => ({ ...prev, classLevel: locked }))
        }
      } catch {}
    }

    async function loadIngestedClasses() {
      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from('curriculums')
          .select('class_level')
          .not('class_level', 'is', null)

        if (!error && data && data.length > 0) {
          const unique = Array.from(
            new Set(data.map((d: any) => d.class_level).filter(Boolean))
          ) as string[]

          unique.sort((a, b) => {
            const numA = parseInt(a.replace(/\D/g, ''), 10) || 0
            const numB = parseInt(b.replace(/\D/g, ''), 10) || 0
            return numA - numB
          })

          if (unique.length > 0) {
            setIngestedClasses(unique)
            setAnswers((prev) => {
              if (lockedFromWaitlist) {
                return { ...prev, classLevel: lockedFromWaitlist }
              }
              if (!unique.includes(prev.classLevel)) {
                return { ...prev, classLevel: unique[0] }
              }
              return prev
            })
          }
        }
      } catch (err) {
        console.warn('Could not load ingested classes:', err)
      }
    }
    loadWaitlistEntitlement().then(loadIngestedClasses)
  }, [])

  // Pre-populate name if user metadata exists
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user?.user_metadata?.full_name && !answers.fullName) {
        setAnswers((prev) => ({
          ...prev,
          fullName: user.user_metadata.full_name,
        }))
        setTextInputValue(user.user_metadata.full_name)
      }
    })
  }, [])

  // Sync text input value on step change
  useEffect(() => {
    if (currentQ.type === 'text') {
      setTextInputValue(answers[currentQ.id] !== undefined ? String(answers[currentQ.id]) : '')
      setTimeout(() => {
        textInputRef.current?.focus()
      }, 150)
    }
  }, [currentStep, currentQ])

  // Clean up recording timer on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current)
    }
  }, [])

  const encodeBlobToWav24kDataUrl = async (blob: Blob): Promise<string> => {
    try {
      const arr = await blob.arrayBuffer()
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      const decoded = await ctx.decodeAudioData(arr.slice(0))
      await ctx.close().catch(() => {})

      const targetRate = 24000
      const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate))
      const offline = new OfflineAudioContext(1, frameCount, targetRate)
      const src = offline.createBufferSource()
      src.buffer = decoded
      src.connect(offline.destination)
      src.start(0)
      const rendered = await offline.startRendering()
      const ch = rendered.getChannelData(0)

      const wavBuf = new ArrayBuffer(44 + ch.length * 2)
      const view = new DataView(wavBuf)
      const writeStr = (off: number, s: string) => {
        for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
      }
      writeStr(0, 'RIFF')
      view.setUint32(4, 36 + ch.length * 2, true)
      writeStr(8, 'WAVE')
      writeStr(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, targetRate, true)
      view.setUint32(28, targetRate * 2, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      writeStr(36, 'data')
      view.setUint32(40, ch.length * 2, true)
      let pos = 44
      for (let i = 0; i < ch.length; i++, pos += 2) {
        const s = Math.max(-1, Math.min(1, ch[i]))
        view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      }
      const bytes = new Uint8Array(wavBuf)
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      }
      return `data:audio/wav;base64,${btoa(bin)}`
    } catch {
      return await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve((reader.result as string) || '')
        reader.readAsDataURL(blob)
      })
    }
  }

  // Start parent voice recording
  const startRecording = async (target: 'sample' | 'consent') => {
    try {
      setVoiceError(null)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      audioChunksRef.current = []
      const recorder = new MediaRecorder(stream)
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data)
      }

      recorder.onstop = async () => {
        const nativeMime = recorder.mimeType || audioChunksRef.current[0]?.type || 'audio/webm'
        const rawBlob = new Blob(audioChunksRef.current, { type: nativeMime })
        const url = URL.createObjectURL(rawBlob)
        const wavDataUrl = await encodeBlobToWav24kDataUrl(rawBlob)
        if (target === 'sample') {
          setRecordedAudioUrl(url)
          setRecordedBase64(wavDataUrl)
        } else {
          setConsentAudioUrl(url)
          setConsentBase64(wavDataUrl)
        }
        stream.getTracks().forEach((track) => track.stop())
      }

      recorder.start()
      setRecordingTarget(target)
      setRecordingSeconds(0)
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev >= 20) {
            stopRecording()
            return prev
          }
          return prev + 1
        })
      }, 1000)
    } catch {
      setVoiceError('Microphone access is required to record a voice sample.')
    }
  }

  // Stop parent voice recording
  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    setRecordingTarget(null)
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current)
  }

  // Submit voice clone request
  const handleCloneVoice = async () => {
    if (!recordedBase64 || !consentBase64 || !parentConsent) return
    setIsCloningVoice(true)
    setVoiceError(null)
    try {
      const res = await fetch('/api/voice/replicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioSample: recordedBase64, consentAudio: consentBase64 }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.voiceKey) {
        setVoiceError(data.error || 'Could not verify voice sample. You can continue with Charon (Default).')
        return
      }
      setClonedVoiceKey(data.voiceKey)
      setAnswers((prev) => ({ ...prev, customVoiceKey: data.voiceKey, preferredVoice: 'Charon' }))
    } catch {
      setVoiceError('Unable to reach the voice service right now. You can continue with Charon (Default).')
    } finally {
      setIsCloningVoice(false)
    }
  }

  // Advance to next question or submit
  const handleNext = async (customValue?: any) => {
    let valueToSave = customValue !== undefined ? customValue : textInputValue

    if (currentQ.id === 'classLevel' && lockedClassLevel) {
      valueToSave = lockedClassLevel
      setClassWarningMessage(null)
    } else if (currentQ.id === 'classLevel' && typeof valueToSave === 'string') {
      const isIngested = ingestedClasses.includes(valueToSave)
      if (!isIngested) {
        const formattedClasses = ingestedClasses.join(', ')
        setClassWarningMessage(
          `This is in prototype. We have only ingested ${formattedClasses}. Please select that.`
        )
        setReactionExpression('gentle-downward-gaze')
        return
      }
      setClassWarningMessage(null)
    }

    if (currentQ.id === 'classLevel' && typeof valueToSave === 'string') {
      const needsStream = isSeniorSecondaryClass(valueToSave)
      if (needsStream && !answers.stream) {
        setAnswers((prev) => ({ ...prev, classLevel: valueToSave }))
        setClassWarningMessage(
          customValue !== undefined
            ? null
            : `Please select your ${valueToSave} stream from the dropdown below to continue.`
        )
        setReactionExpression('attentive-left')
        return
      }
      if (!needsStream && answers.stream) {
        setAnswers((prev) => ({ ...prev, stream: '' }))
      }
    }

    setReactionExpression('joyful-wide')
    setTimeout(() => {
      setReactionExpression(undefined)
    }, 700)

    const updatedAnswers: Record<string, any> = {
      ...answers,
      [currentQ.id]: valueToSave,
      ...(currentQ.id === 'classLevel' && !isSeniorSecondaryClass(valueToSave) ? { stream: '' } : {}),
    }

    if (currentQ.id === 'preferredLanguage' && typeof valueToSave === 'string') {
      const langConfig = getLanguageVoiceConfig(valueToSave)
      updatedAnswers.preferredVoice = langConfig.defaultVoice || 'Sola'
    }

    setAnswers(updatedAnswers)

    if (currentStep < QUESTIONS.length - 1) {
      setCurrentStep((prev) => prev + 1)
    } else {
      await submitOnboarding(updatedAnswers)
    }
  }

  const handleBack = () => {
    setClassWarningMessage(null)
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1)
    }
  }

  const handleSkip = () => {
    setClassWarningMessage(null)
    const activeClass = lockedClassLevel || answers.classLevel
    if (currentQ.id === 'classLevel' && isSeniorSecondaryClass(activeClass) && !answers.stream) {
      setClassWarningMessage(`Please select your ${activeClass} stream from the dropdown below to continue.`)
      return
    }
    if (currentStep < QUESTIONS.length - 1) {
      setCurrentStep((prev) => prev + 1)
    } else {
      const langVoice = getLanguageVoiceConfig(answers.preferredLanguage).defaultVoice || 'Sola'
      const finalAnswers = { ...answers, preferredVoice: answers.preferredVoice || langVoice }
      submitOnboarding(finalAnswers)
    }
  }

  const handleSkipToDefaultMaleVoice = async () => {
    setSubmitError(null)
    setClonedVoiceKey(null)
    const langVoice = getLanguageVoiceConfig(answers.preferredLanguage).defaultVoice || 'Sola'
    const finalAnswers = { ...answers, preferredVoice: langVoice, customVoiceKey: null }
    setAnswers(finalAnswers)
    await submitOnboarding(finalAnswers)
  }

  const submitOnboarding = async (dataToSubmit: Record<string, any>) => {
    setSubmitError(null)
    setIsSubmitting(true)
    const langVoice = getLanguageVoiceConfig(dataToSubmit.preferredLanguage).defaultVoice || 'Sola'
    const payload: Phase4OnboardingData = {
      fullName: dataToSubmit.fullName || 'Student',
      classLevel: dataToSubmit.classLevel || 'Class 10',
      stream: dataToSubmit.stream || undefined,
      targetBoard: dataToSubmit.targetBoard || 'CBSE',
      preferredLanguage: dataToSubmit.preferredLanguage || 'English',
      learningPace: dataToSubmit.learningPace || 'steady_and_balanced',
      preferredVoice: dataToSubmit.preferredVoice || langVoice,
    }

    try {
      const res = await completeOnboardingAction(payload)
      if (res?.error) {
        if (res.error.includes('Authentication required')) {
          if (typeof window !== 'undefined') {
            localStorage.setItem('pending_onboarding', JSON.stringify(payload))
          }
          router.push('/login')
          return
        }
        setSubmitError(res.error)
        setIsSubmitting(false)
        return
      }
      if (res?.redirectTo && typeof window !== 'undefined') {
        window.location.assign(res.redirectTo)
        return
      }
      router.push('/dashboard')
    } catch (err) {
      console.error('[Onboarding] Submit failed:', err)
      setSubmitError('Unable to save your learning profile right now. Please try again.')
      setIsSubmitting(false)
    }
  }

  const handleTextFormSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!textInputValue.trim() || isSubmitting) return
    handleNext(textInputValue.trim())
  }

  const activeSobiExpression =
    reactionExpression ||
    hoverExpression ||
    (textInputValue.trim().length > 0 ? 'downward-gaze' : currentQ.sobiExpression)

  return (
    <div className="relative min-h-screen w-full bg-[var(--canvas-base)] text-[var(--ink-primary)] overflow-x-hidden overflow-y-auto flex flex-col font-sans select-none">
      {/* Paper Grid Canvas Background */}
      <div
        className="pointer-events-none absolute inset-0 z-0 opacity-40"
        style={{
          backgroundImage: `
            linear-gradient(to right, var(--border-subtle) 1px, transparent 1px),
            linear-gradient(to bottom, var(--border-subtle) 1px, transparent 1px)
          `,
          backgroundSize: '24px 24px',
        }}
      />

      {/* 1. Header Toolbar */}
      <header className="relative z-20 flex h-16 w-full items-center justify-between px-6 sm:px-10">
        <div className="flex items-center gap-3">
          {currentStep > 0 && (
            <button
              type="button"
              onClick={handleBack}
              disabled={isSubmitting}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-white/80 text-[var(--ink-secondary)] shadow-xs transition-all hover:bg-white hover:text-[var(--ink-primary)] active:scale-95 disabled:opacity-50 cursor-pointer"
              aria-label="Previous question"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Minimal Progress Bar (Top Center) */}
        <div className="w-48 sm:w-64">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
            <motion.div
              className="h-full bg-[var(--accent-primary)] rounded-full"
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMuted(!isMuted)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-white/80 text-[var(--ink-secondary)] shadow-xs transition-all hover:bg-white hover:text-[var(--ink-primary)] active:scale-95 cursor-pointer"
            title={isMuted ? 'Unmute voice questions' : 'Mute voice questions'}
            aria-label="Toggle voice"
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleSkip}
            disabled={isSubmitting}
            className="text-sm font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink-primary)] cursor-pointer"
          >
            Skip
          </button>
        </div>
      </header>

      {/* 2. Main Question Area */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 pb-28 pt-2">
        <AnimatePresence mode="wait">
          {/* A. TEXT INPUT MODE */}
          {currentQ.type === 'text' && (
            <motion.div
              key={`q-text-${currentQ.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.25 }}
              className="flex flex-col items-center justify-center"
            >
              <SobiVectorBot
                message={currentQ.title}
                subtitle={currentQ.subtitle}
                bubblePosition="top"
                audioSrc={currentQ.audioFile}
                isMuted={isMuted}
                onToggleMute={() => setIsMuted(!isMuted)}
                size={140}
                lookAt="input"
                expression={activeSobiExpression}
                isTyping={textInputValue.trim().length > 0}
              />
            </motion.div>
          )}

          {/* B. OPTION SELECTION MODE */}
          {currentQ.type === 'select' && (
            <motion.div
              key={`q-select-${currentQ.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.25 }}
              className="flex w-full max-w-[560px] flex-col items-center"
            >
              <div className="mb-6 flex w-full items-center justify-start pl-2">
                <SobiVectorBot
                  message={currentQ.title}
                  subtitle={currentQ.subtitle}
                  bubblePosition="right"
                  audioSrc={currentQ.audioFile}
                  isMuted={isMuted}
                  onToggleMute={() => setIsMuted(!isMuted)}
                  size={105}
                  lookAt="cursor"
                  expression={activeSobiExpression}
                />
              </div>

              <div className="w-full rounded-2xl border border-[var(--border-subtle)] bg-white/95 p-3.5 shadow-xs backdrop-blur-sm">
                {currentQ.id === 'classLevel' && lockedClassLevel && (
                  <div className="mb-3.5 flex items-center gap-2.5 rounded-xl border border-secondary/30 bg-secondary/10 px-3.5 py-3 text-xs text-ink-primary">
                    <Lock className="h-4 w-4 shrink-0 text-secondary" />
                    <span className="font-medium leading-relaxed">
                      <strong>{lockedClassLevel}</strong> is locked to your Crash Course enrollment and cannot be changed.
                    </span>
                  </div>
                )}

                {classWarningMessage && currentQ.id === 'classLevel' && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-3.5 flex items-start gap-2.5 rounded-xl border border-[var(--accent-warm-border)] bg-[var(--accent-warm-soft)] px-3.5 py-3 text-xs text-[var(--accent-warm)] shadow-xs"
                  >
                    <Info className="h-4 w-4 shrink-0 mt-0.5" />
                    <span className="font-medium leading-relaxed">{classWarningMessage}</span>
                  </motion.div>
                )}

                <div className="flex flex-col gap-2.5">
                  {currentQ.options?.map((opt) => {
                    const isClassQuestion = currentQ.id === 'classLevel'
                    const isLockedOut = isClassQuestion && Boolean(lockedClassLevel) && opt.value !== lockedClassLevel
                    const isLockedSelected = isClassQuestion && Boolean(lockedClassLevel) && opt.value === lockedClassLevel
                    const isSelected = answers[currentQ.id] === opt.value || isLockedSelected
                    const isDisabled = !!opt.disabled || isLockedOut
                    const isClassIngested = isClassQuestion ? ingestedClasses.includes(opt.value) : true
                    const displayBadge =
                      isLockedSelected
                        ? 'Enrolled · Fixed'
                        : opt.badge ||
                          (isClassQuestion ? (isClassIngested ? 'Ready' : 'Prototype') : undefined)

                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => {
                          if (!isDisabled) handleNext(opt.value)
                        }}
                        onMouseEnter={() => !isDisabled && setHoverExpression('attentive-left')}
                        onMouseLeave={() => !isDisabled && setHoverExpression(undefined)}
                        className={`group flex w-full items-center justify-between gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-all cursor-pointer ${
                          isDisabled
                            ? 'cursor-not-allowed border-[var(--border-subtle)] bg-[var(--canvas-soft)] opacity-60'
                            : isSelected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-xs'
                            : 'border-[var(--border-subtle)] bg-white hover:border-[var(--border-strong)] hover:bg-[var(--canvas-soft)]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <SparkleStar className="h-5 w-5 shrink-0 transition-transform group-hover:scale-110" />
                          <span className="text-[15px] font-medium text-[var(--ink-primary)]">
                            {opt.label}
                          </span>
                        </div>
                        {displayBadge && (
                          <span className="shrink-0 rounded-full border border-[var(--accent-warm-border)] bg-[var(--accent-warm-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-warm)]">
                            {displayBadge}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>

                {currentQ.id === 'classLevel' &&
                  isSeniorSecondaryClass(lockedClassLevel || answers.classLevel) && (
                    <motion.div
                      id="onboarding-stream-card"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="mt-4 rounded-xl border border-[var(--accent-primary)]/25 bg-[var(--canvas-soft)] p-3.5"
                    >
                      <label
                        htmlFor="onboarding-stream-select"
                        className="block text-xs font-semibold tracking-wide text-[var(--ink-primary)] mb-1"
                      >
                        Which stream are you in? ({lockedClassLevel || answers.classLevel})
                      </label>
                      <p className="text-[11px] text-[var(--ink-secondary)] mb-2">
                        Provides your exact Science or Commerce subjects and daily schedule.
                      </p>
                      <AnimatedSelect
                        id="onboarding-stream-select"
                        value={answers.stream || ''}
                        onChange={(val) => {
                          setClassWarningMessage(null)
                          setAnswers((prev) => ({
                            ...prev,
                            classLevel: lockedClassLevel || prev.classLevel,
                            stream: val,
                          }))
                        }}
                        placeholder="Select your stream (PCM, PCB, Commerce...)"
                        options={SENIOR_SECONDARY_STREAMS.map((s) => ({
                          value: s.id,
                          label: s.label,
                        }))}
                      />
                      {answers.stream && (() => {
                        const chosen = getStreamOption(answers.stream)
                        if (!chosen) return null
                        return (
                          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-xs text-[var(--ink-secondary)]">
                              Subjects: <span className="font-medium text-[var(--ink-primary)]">{chosen.subjects.join(', ')}</span>
                            </p>
                            <button
                              type="button"
                              onClick={() => handleNext(lockedClassLevel || answers.classLevel)}
                              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white transition-colors hover:opacity-95"
                            >
                              Continue with {chosen.shortLabel}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )
                      })()}
                    </motion.div>
                  )}
              </div>
            </motion.div>
          )}

          {/* C. STEP 6: VOICE PERSONA + PARENT VOICE CLONING CARD */}
          {currentQ.type === 'voice_selection' && (
            <motion.div
              key="q-voice-persona"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.25 }}
              className="flex w-full max-w-[620px] flex-col items-center gap-4 max-h-[72vh] overflow-y-auto pr-1"
            >
              <div className="flex w-full items-center justify-start pl-2">
                <SobiVectorBot
                  message="Pick your teacher's voice persona"
                  subtitle="Default realistic male voice (Charon), or optionally clone parent's voice"
                  bubblePosition="right"
                  audioSrc={currentQ.audioFile}
                  isMuted={isMuted}
                  onToggleMute={() => setIsMuted(!isMuted)}
                  size={105}
                  lookAt="cursor"
                  expression={activeSobiExpression}
                />
              </div>

              {/* Fast-track: One-Click Skip to Default Male Voice */}
              <div className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-white border border-[var(--border-subtle)] shadow-xs">
                <div>
                  <h4 className="text-sm font-semibold text-[var(--ink-primary)]">
                    Default Realistic Male Voice (Charon)
                  </h4>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    Calm, patient, authoritative master mentor. No setup required.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSkipToDefaultMaleVoice}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer whitespace-nowrap"
                >
                  Use Charon (Default)
                </button>
              </div>

              {/* Optional Parent Voice Cloning Feature Card */}
              <div className="w-full rounded-2xl border border-[var(--accent-warm-border)] bg-[var(--accent-warm-soft)]/50 p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex items-center gap-2 text-[var(--accent-warm)]">
                  <Sparkles className="w-4 h-4" />
                  <h3 className="text-sm font-bold tracking-tight">
                    Optional: Clone Parent Voice for Teacher
                  </h3>
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Record a 10–20 second audio sample of parent reading any textbook sentence. The AI tutor can synthesize lessons in this familiar parental voice.
                </p>

                {/* Recorder Controls: 1. Sample, 2. Consent statement */}
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    {recordingTarget !== 'sample' ? (
                      <button
                        type="button"
                        disabled={isRecording}
                        onClick={() => void startRecording('sample')}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--canvas-soft)] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Mic className="w-4 h-4 text-[var(--accent-warm)]" />
                        <span>{recordedAudioUrl ? '1. Re-record Voice Sample' : '1. Record Voice Sample (10-20s)'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer animate-pulse"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        <span>Stop Sample ({recordingSeconds}s)</span>
                      </button>
                    )}

                    {recordedAudioUrl && recordingTarget !== 'sample' && (
                      <audio src={recordedAudioUrl} controls className="h-8 max-w-[200px]" />
                    )}
                  </div>

                  {recordedAudioUrl && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-white/90 p-3 space-y-2">
                      <p className="text-[11px] font-medium text-[var(--ink-secondary)]">
                        2. Record yourself reading this exact consent phrase aloud:
                      </p>
                      <p className="text-xs font-semibold text-[var(--ink-primary)] italic">
                        &ldquo;{CONSENT_PHRASE}&rdquo;
                      </p>
                      <div className="flex flex-wrap items-center gap-3">
                        {recordingTarget !== 'consent' ? (
                          <button
                            type="button"
                            disabled={isRecording}
                            onClick={() => void startRecording('consent')}
                            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--canvas-soft)] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <Mic className="w-3.5 h-3.5 text-[var(--accent-warm)]" />
                            <span>{consentAudioUrl ? 'Re-record Consent Phrase' : 'Record Consent Phrase (5-10s)'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={stopRecording}
                            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer animate-pulse"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop Consent ({recordingSeconds}s)</span>
                          </button>
                        )}
                        {consentAudioUrl && recordingTarget !== 'consent' && (
                          <audio src={consentAudioUrl} controls className="h-8 max-w-[200px]" />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {voiceError && (
                  <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {voiceError}
                  </p>
                )}

                {/* Parent Consent Checkbox */}
                {recordedAudioUrl && consentAudioUrl && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--ink-secondary)]">
                      <input
                        type="checkbox"
                        checked={parentConsent}
                        onChange={(e) => setParentConsent(e.target.checked)}
                        className="mt-0.5 rounded border-[var(--border-strong)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
                      />
                      <span>
                        I confirm that I am the parent/guardian and I give consent to replicate this voice for personalized tutoring.
                      </span>
                    </label>

                    <button
                      type="button"
                      disabled={!parentConsent || isCloningVoice || !!clonedVoiceKey}
                      onClick={handleCloneVoice}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-warm)] hover:bg-[var(--accent-warm-hover)] text-white text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {isCloningVoice ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Generating Voice Model...</span>
                        </>
                      ) : clonedVoiceKey ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Voice Model Ready & Bound</span>
                        </>
                      ) : (
                        <span>Generate & Bind Parent Voice</span>
                      )}
                    </button>

                    {clonedVoiceKey && (
                      <p className="text-xs font-medium text-[var(--accent-warm)] flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" />
                        Parent voice key minted: <span className="font-mono text-xs">{clonedVoiceKey.slice(0, 18)}...</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Or Select Prebuilt Studio Voice */}
              <div className="w-full rounded-2xl border border-[var(--border-subtle)] bg-white/95 p-3.5 shadow-xs space-y-2">
                <span className="text-xs font-bold text-[var(--ink-muted)]">
                  Or select a studio persona:
                </span>
                <div className="flex flex-col gap-2">
                  {currentQ.options?.map((opt) => {
                    const isSelected = answers.preferredVoice === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setAnswers((prev) => ({ ...prev, preferredVoice: opt.value }))
                        }}
                        className={`flex w-full items-center justify-between p-3 rounded-xl border text-left text-xs font-medium transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--ink-primary)] font-semibold'
                            : 'border-[var(--border-subtle)] bg-white hover:bg-[var(--canvas-soft)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {isSelected && <Check className="w-4 h-4 text-[var(--accent-primary)]" />}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Final Submit Error Banner & Button */}
              {submitError && (
                <div
                  role="alert"
                  className="w-full flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
                >
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{submitError}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => submitOnboarding(answers)}
                disabled={isSubmitting}
                className="w-full py-3.5 px-6 rounded-2xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold shadow-xs transition-all active:scale-[0.99] cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Finalizing Classroom...</span>
                  </>
                ) : (
                  <>
                    <span>Go to my classroom</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* 3. Bottom Pill Input (For Text Questions) */}
      {currentQ.type === 'text' && (
        <footer className="fixed bottom-10 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 px-4">
          <form
            onSubmit={handleTextFormSubmit}
            className="flex items-center rounded-2xl border-2 border-[var(--accent-primary)] bg-white px-4 py-2.5 shadow-md transition-all focus-within:ring-2 focus-within:ring-[var(--accent-primary)]/20"
          >
            <input
              ref={textInputRef}
              type="text"
              value={textInputValue}
              onChange={(e) => setTextInputValue(e.target.value)}
              placeholder={currentQ.placeholder}
              className="flex-1 bg-transparent text-[15px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!textInputValue.trim() || isSubmitting}
              className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-white transition-all hover:bg-[var(--accent-primary-hover)] active:scale-95 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              aria-label="Submit answer"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </form>
        </footer>
      )}

      {/* Global submission overlay if submitting */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/70 backdrop-blur-sm">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--accent-primary)] mb-3" />
          <p className="text-sm font-medium text-[var(--ink-secondary)]">
            Setting up your personalized classroom...
          </p>
        </div>
      )}
    </div>
  )
}
