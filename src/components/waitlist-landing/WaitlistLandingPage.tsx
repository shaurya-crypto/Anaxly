'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Check,
  CheckSquare,
  FileText,
  HelpCircle,
  Layers,
  PenTool,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react'
import './waitlistLanding.css'
import { LineField } from './LineField'
import { LandingNav } from './LandingNav'
import { LandingFooter } from './LandingFooter'
import { AuthCtaPair, WidePrimaryAuthCta } from './AuthActionButtons'
import { LaunchRibbon } from './LaunchAnnouncement'
// import { LaunchPill, LaunchRibbon } from './LaunchAnnouncement'
import { cdnAssetUrl } from '@/lib/cdnUrl'
import { BlurFade, BorderBeam, GradientText, Marquee, NumberTicker, StaggerText, TiltCard } from './Magic'

const HEADLINES = [
  ['Understand every chapter.', 'Score higher in your boards.'],
  ['Stuck on a doubt at 11 pm?', 'Ask your tutor, right now.'],
  ['Stop memorising formulas.', 'Learn why they are true.'],
  ['A personal tutor for you.', 'At half the usual cost.'],
  ['CBSE, ICSE & IB.', 'Taught live, one-on-one.'],
] as const

const TOPICS_A = [
  'Quadratic Equations',
  'Laws of Motion',
  'Chemical Reactions',
  'Trigonometry',
  'Electricity',
  'Linear Equations',
  'Light & Reflection',
  'Probability',
] as const

const TOPICS_B = [
  'Integration',
  'Photosynthesis',
  'Electrostatics',
  'Carbon Compounds',
  'Matrices',
  'Gravitation',
  'Coordinate Geometry',
  'Heredity',
] as const

const STATS = [
  { v: 4, suffix: '', label: 'classes covered, 9 to 12' },
  { v: 100, suffix: '%', label: 'aligned to your board syllabus' },
  { v: 50, suffix: '%', label: 'less than a private tutor' },
  { v: 24, suffix: '×7', label: 'doubt solving, any hour' },
] as const

const PAINS = [
  {
    h: 'You read the chapter, but it does not click.',
    p: 'Textbooks state the law. Nobody shows you why it is true, so it does not stick.',
  },
  {
    h: 'Too shy to ask in a class of 40.',
    p: 'Doubts pile up quietly until the exam, when it is too late.',
  },
  {
    h: 'A good private tutor costs a fortune.',
    p: 'And even they cannot be there at 11 pm, the night before a test.',
  },
] as const

const STEPS = [
  {
    n: '01',
    h: 'Pick a chapter',
    p: 'Choose your class, board and topic. Anaxly follows your syllabus module by module.',
  },
  {
    n: '02',
    h: 'Learn it live, out loud',
    p: 'Your tutor talks with you, writes each step on the chalkboard and pauses to check you understood.',
  },
  {
    n: '03',
    h: 'Practise and remember',
    p: 'Save clean chalkboard notes, review flashcards and solve board-style questions for that same chapter.',
  },
] as const

const OUTCOMES = [
  'Understand the "why" behind every formula, not just the formula',
  'Write derivations and answers the way board examiners award marks',
  'Clear every doubt the moment it comes up, any time of day',
  'Clean chalkboard notes and flashcards after each class, ready for revision',
  'Interactive graphs, flowcharts and visual diagrams built as you learn',
  'All for about half the cost of a private home tutor',
] as const

const ORBIT = [
  { h: 'Chalkboard', p: 'Every step, drawn live.', Icon: PenTool },
  { h: 'Doubts', p: 'Ask anything, anytime.', Icon: HelpCircle },
  { h: 'Notes', p: 'Saved straight from class.', Icon: FileText },
  { h: 'Flashcards', p: 'Remember what you learnt.', Icon: Layers },
  { h: 'Past papers', p: 'Practise with marking keys.', Icon: CheckSquare },
  { h: 'Graphs', p: 'See the maths move.', Icon: Activity },
] as const

export function WaitlistLandingPage() {
  const [headline, setHeadline] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setHeadline((h) => (h + 1) % HEADLINES.length), 3500)
    return () => window.clearInterval(id)
  }, [])

  const video = useRef<HTMLVideoElement>(null)
  const videoFrameRef = useRef<HTMLDivElement>(null)
  const [videoMuted, setVideoMuted] = useState(true)
  const [videoSoundError, setVideoSoundError] = useState(false)
  const [videoStarted, setVideoStarted] = useState(false)

  // Progressive enhancement scroll-zoom fallback for browsers without CSS view-timeline support
  useEffect(() => {
    const frame = videoFrameRef.current
    if (!frame || typeof window === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline', 'view()')) return

    let rafId = 0
    const updateZoom = () => {
      rafId = 0
      const rect = frame.getBoundingClientRect()
      const vh = window.innerHeight || 800
      const startTop = vh * 0.96
      const endTop = vh * 0.22
      const rawProgress = Math.max(0, Math.min(1, (startTop - rect.top) / Math.max(1, startTop - endTop)))
      const eased = rawProgress * rawProgress // ease-in progression
      const scale = 0.76 + 0.24 * eased
      const translateY = (1 - eased) * 28
      const opacity = 0.88 + 0.12 * eased
      frame.style.transform = `scale(${scale.toFixed(4)}) translateY(${translateY.toFixed(1)}px)`
      frame.style.opacity = opacity.toFixed(3)
    }

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateZoom)
    }

    updateZoom()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      frame.style.transform = ''
      frame.style.opacity = ''
    }
  }, [])

  useEffect(() => {
    const el = video.current
    if (!el) return
    el.muted = true
    let visible = false
    let sourceAttached = false
    const attachSource = () => {
      if (sourceAttached) return
      sourceAttached = true
      if (!el.getAttribute('src')) {
        el.src = cdnAssetUrl('/demo.mp4')
        el.load()
      }
    }
    const sync = () => {
      if (visible && !document.hidden) {
        attachSource()
        el.play().catch(() => {})
      } else {
        el.pause()
      }
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) attachSource()
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.5
        sync()
      },
      { rootMargin: '320px 0px', threshold: [0, 0.5] },
    )
    observer.observe(el)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
      el.pause()
    }
  }, [])

  const toggleVideoSound = async () => {
    const el = video.current
    if (!el) return

    if (!videoMuted) {
      el.muted = true
      setVideoMuted(true)
      setVideoSoundError(false)
      return
    }

    if (!el.getAttribute('src')) {
      el.src = cdnAssetUrl('/demo.mp4')
      el.load()
    }

    el.muted = false
    el.volume = 1
    try {
      await el.play()
      setVideoStarted(true)
      setVideoMuted(false)
      setVideoSoundError(false)
    } catch {
      el.muted = true
      setVideoMuted(true)
      setVideoSoundError(true)
    }
  }

  return (
    <div className="wl-root wl-has-ribbon">
      <LaunchRibbon />
      <LineField />
      <LandingNav />

      <main className="wl-main">
        <section className="wl-hero">
          <div className="wl-hero-inner">
            <h1 className="wl-hero-title">
              <span key={headline} className="wl-headline-swap">
                <span>{HEADLINES[headline][0]}</span>{' '}
                <em>
                  <GradientText>{HEADLINES[headline][1]}</GradientText>
                </em>
              </span>
            </h1>
            <p className="wl-lede">
              Anaxly is your own AI tutor that teaches you live through 1-on-1 interactive classes. It explains each
              step on a chalkboard, asks you questions until it clicks, and prepares you for what board examiners mark.
            </p>
            <AuthCtaPair size="lg" signedInLabel="Go to Dashboard" />
          </div>

          <aside className="wl-float-card wl-fc-left" aria-hidden="true">
            <span className="wl-wave">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <strong>
              It asks.
              <br />
              You think.
            </strong>
            <span>1 on 1 live classes, on voice.</span>
          </aside>

          <aside className="wl-float-card wl-fc-right" aria-hidden="true">
            <span className="wl-fc-subjects">
              <b>∑</b>
              <b>⚛</b>
              <b>⚗</b>
              <b>📈</b>
            </span>
            <strong>
              Your syllabus,
              <br />
              covered.
            </strong>
            <span>Classes 9–12 for CBSE, ICSE &amp; IB.</span>
          </aside>

          <div className="wl-stage" aria-hidden="true">
            <div className="wl-orbit">
              {ORBIT.map((c, i) => {
                const Icon = c.Icon
                return (
                  <div key={c.h} className="wl-orbit-card" style={{ ['--i' as string]: i }}>
                    <span className="wl-oc-icon">
                      <Icon size={17} strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <span>
                      <b>{c.h}</b>
                      <small>{c.p}</small>
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="wl-stage-board">
              <span>v² = u² + 2as</span>
              <small>derived live, step by step</small>
            </div>
          </div>
        </section>

        <section className="wl-lp-stats" aria-label="Anaxly in numbers">
          {STATS.map((x) => (
            <div key={x.label} className="wl-lp-stat">
              <strong>
                <NumberTicker value={x.v} suffix={x.suffix} />
              </strong>
              <span>{x.label}</span>
            </div>
          ))}
        </section>

        <section className="wl-lp-topics" aria-label="Topics Anaxly teaches">
          <Marquee duration={45}>
            {TOPICS_A.map((t) => (
              <span key={t} className="wl-lp-chip">
                {t}
              </span>
            ))}
          </Marquee>
          <Marquee duration={50} reverse>
            {TOPICS_B.map((t) => (
              <span key={t} className="wl-lp-chip">
                {t}
              </span>
            ))}
          </Marquee>
        </section>

        <section id="about" className="wl-lp-sec" aria-labelledby="pain-h">
          <div className="wl-lp-head">
            <h2 id="pain-h">
              <StaggerText text="Sound familiar?" />
            </h2>
          </div>
          <div className="wl-lp-grid">
            {PAINS.map((x, i) => (
              <BlurFade key={x.h} delay={i * 0.1}>
                <TiltCard className="wl-lp-card">
                  <h3>{x.h}</h3>
                  <p>{x.p}</p>
                </TiltCard>
              </BlurFade>
            ))}
          </div>
          <p className="wl-lp-bridge">Anaxly fixes all three: a patient tutor, just for you, whenever you need it.</p>
        </section>

        <section className="wl-video-sec" aria-label="Anaxly walkthrough">
          <div ref={videoFrameRef} className="wl-video-frame">
            <video
              ref={video}
              poster={cdnAssetUrl('/demo-poster.jpg')}
              muted={videoMuted}
              onPlaying={() => setVideoStarted(true)}
              loop
              playsInline
              disablePictureInPicture
              controlsList="nodownload nofullscreen noremoteplayback"
              preload="none"
              {...({ loading: 'lazy' } as Record<string, string>)}
              width={1280}
              height={720}
              aria-label="Anaxly classroom walkthrough"
            />
            <button
              type="button"
              className="wl-video-sound-toggle"
              onClick={toggleVideoSound}
              aria-label={!videoStarted ? 'Play video with sound' : videoMuted ? 'Turn video sound on' : 'Mute video sound'}
              aria-pressed={!videoMuted}
            >
              {!videoStarted ? (
                <Play size={17} aria-hidden="true" />
              ) : videoMuted ? (
                <Volume2 size={17} aria-hidden="true" />
              ) : (
                <VolumeX size={17} aria-hidden="true" />
              )}
              <span>{!videoStarted ? 'Play video' : videoMuted ? 'Turn sound on' : 'Mute sound'}</span>
            </button>
            {videoSoundError && (
              <p className="wl-video-sound-message" role="status">
                Sound could not start. Tap the button to try again.
              </p>
            )}
          </div>
        </section>

        <section id="how-it-works" className="wl-lp-sec" aria-labelledby="how-h">
          <div className="wl-lp-head">
            <h2 id="how-h">
              <StaggerText text="Three steps. Every chapter." />
            </h2>
          </div>
          <ol className="wl-lp-steps">
            {STEPS.map((x, i) => (
              <li key={x.n}>
                <BlurFade delay={i * 0.12} className="wl-lp-step">
                  <TiltCard className="wl-lp-card">
                    <span className="wl-lp-num">{x.n}</span>
                    <h3>{x.h}</h3>
                    <p>{x.p}</p>
                  </TiltCard>
                </BlurFade>
              </li>
            ))}
          </ol>
        </section>

        <section className="wl-lp-sec" aria-labelledby="out-h">
          <div className="wl-lp-outcome">
            <BorderBeam duration={9} />
            <div className="wl-lp-head left">
              <h2 id="out-h">
                <StaggerText text="Walk into the exam hall ready." />
              </h2>
            </div>
            <ul className="wl-lp-checks">
              {OUTCOMES.map((o, i) => (
                <li key={o}>
                  <BlurFade delay={i * 0.07} className="wl-lp-check-row">
                    <span>
                      <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                    </span>
                    {o}
                  </BlurFade>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="wl-closing">
          <div className="wl-closing-card">
            <div className="wl-closing-copy">
              <h2>Ready to finally get it?</h2>
              <p className="wl-closing-sub">
                Pick a chapter and learn step by step with your own AI tutor.
              </p>
              <WidePrimaryAuthCta size="lg" />
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  )
}
