/**
 * chalkEffects.ts
 * Authentic chalkboard writing sensory layer:
 * 1. ChalkSoundEngine: Web Audio API procedural chalk-on-slate friction synthesis
 *    calibrated subtly below voice volume, modulated by glyph type & writing speed.
 * 2. ChalkDustParticleSystem: 60fps overlay <canvas> emitting lightweight falling
 *    chalk flecks around the active writing nib without touching Excalidraw's scene.
 */

export class ChalkSoundEngine {
  private ctx: AudioContext | null = null
  private noiseBuffer: AudioBuffer | null = null
  private sourceNode: AudioBufferSourceNode | null = null
  private bandpass: BiquadFilterNode | null = null
  private masterGain: GainNode | null = null
  private active = false
  private lastTapAt = 0

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!AudioCtx) return null
        this.ctx = new AudioCtx()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
      if (!this.noiseBuffer && this.ctx) {
        const sampleRate = this.ctx.sampleRate
        const length = Math.floor(sampleRate * 2.0)
        const buffer = this.ctx.createBuffer(1, length, sampleRate)
        const data = buffer.getChannelData(0)
        // Warm pink-tinted micro-grain noise approximating dry slate friction
        let b0 = 0
        let b1 = 0
        let b2 = 0
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1
          b0 = 0.997 * b0 + white * 0.029
          b1 = 0.985 * b1 + white * 0.032
          b2 = 0.95 * b2 + white * 0.048
          const grain = (b0 + b1 + b2 + white * 0.36) * 0.52
          // Micro chalk-skip modulation for dry tactile texture
          const microTap = Math.random() < 0.015 ? (Math.random() * 2 - 1) * 0.4 : 0
          data[i] = Math.max(-1, Math.min(1, grain + microTap))
        }
        this.noiseBuffer = buffer
      }
      return this.ctx
    } catch {
      return null
    }
  }

  public startStroke(): void {
    const ctx = this.ensureContext()
    if (!ctx || !this.noiseBuffer || ctx.state !== 'running') return
    try {
      this.stopStroke(true)

      const src = ctx.createBufferSource()
      src.buffer = this.noiseBuffer
      src.loop = true

      const highpass = ctx.createBiquadFilter()
      highpass.type = 'highpass'
      highpass.frequency.value = 920

      const bandpass = ctx.createBiquadFilter()
      bandpass.type = 'bandpass'
      bandpass.frequency.value = 2150
      bandpass.Q.value = 1.65

      const presence = ctx.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 3400
      presence.gain.value = 3.5

      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.022, ctx.currentTime + 0.025)

      src.connect(highpass)
      highpass.connect(bandpass)
      bandpass.connect(presence)
      presence.connect(gain)
      gain.connect(ctx.destination)

      src.start(0, Math.random() * 1.4)
      this.sourceNode = src
      this.bandpass = bandpass
      this.masterGain = gain
      this.active = true
    } catch {
      this.active = false
    }
  }

  public stepCharacter(ch: string, speedNorm = 0.5): void {
    const ctx = this.ensureContext()
    if (!ctx || ctx.state !== 'running') return
    if (!this.active) {
      this.startStroke()
    }
    if (!this.masterGain || !this.bandpass) return

    const now = ctx.currentTime
    try {
      if (!ch || /\s/.test(ch)) {
        // Lift chalk silently between words/lines
        this.masterGain.gain.setTargetAtTime(0.0004, now, 0.015)
        return
      }

      const clampedSpeed = Math.max(0.15, Math.min(1.4, speedNorm))
      const isHeavyPunct = /[=+\-×÷√∫∑∂→⇒]/.test(ch)
      const jitter = (Math.random() - 0.5) * 420
      const targetFreq = (isHeavyPunct ? 1850 : 2180) + clampedSpeed * 260 + jitter
      const targetGain = (isHeavyPunct ? 0.032 : 0.024 + Math.random() * 0.011) * Math.min(1.15, 0.75 + clampedSpeed * 0.35)

      this.bandpass.frequency.setTargetAtTime(targetFreq, now, 0.014)
      this.masterGain.gain.setTargetAtTime(targetGain, now, 0.012)

      // Subtle dry chalk "tap" accent every ~90ms on non-space glyphs
      if (now - this.lastTapAt > 0.09) {
        this.lastTapAt = now
        this.masterGain.gain.setValueAtTime(Math.min(0.042, targetGain * 1.3), now)
        this.masterGain.gain.setTargetAtTime(targetGain, now + 0.014, 0.018)
      }
    } catch {}
  }

  public stopStroke(immediate = false): void {
    if (!this.active && !this.sourceNode) return
    this.active = false
    const src = this.sourceNode
    const gain = this.masterGain
    const ctx = this.ctx
    this.sourceNode = null
    this.bandpass = null
    this.masterGain = null

    if (!src) return
    try {
      if (ctx && gain && !immediate) {
        const now = ctx.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 0.015), now)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045)
        setTimeout(() => {
          try {
            src.stop()
            src.disconnect()
          } catch {}
        }, 65)
      } else {
        src.stop()
        src.disconnect()
      }
    } catch {}
  }

  public dispose(): void {
    this.stopStroke(true)
    if (this.ctx) {
      void this.ctx.close().catch(() => {})
      this.ctx = null
    }
    this.noiseBuffer = null
  }
}

interface ChalkParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  age: number
  maxLife: number
  color: string
  rotation: number
  vRot: number
}

interface SettledDust {
  cx: number
  cy: number
  size: number
  alpha: number
  color: string
  rotation: number
}

export class ChalkDustParticleSystem {
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private particles: ChalkParticle[] = []
  private settled: SettledDust[] = []
  private rafId: number | null = null
  private lastTickAt = 0
  private getTransform?: () => { scrollX: number; scrollY: number; zoom: number }

  public attach(
    canvas: HTMLCanvasElement | null,
    getTransform?: () => { scrollX: number; scrollY: number; zoom: number }
  ): void {
    this.canvas = canvas
    this.ctx = canvas ? canvas.getContext('2d') : null
    if (getTransform) this.getTransform = getTransform
    if (!canvas) {
      this.clear()
    }
  }

  public spawnAt(screenX: number, screenY: number, color: string, count = 4): void {
    if (!this.canvas || !this.ctx || typeof window === 'undefined') return
    if (this.particles.length > 140) {
      this.particles.splice(0, this.particles.length - 120)
    }

    const total = Math.max(1, Math.min(10, count))
    for (let i = 0; i < total; i++) {
      const useWhiteDust = Math.random() < 0.35
      this.particles.push({
        x: screenX + (Math.random() - 0.5) * 8,
        y: screenY + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.45) * 0.95,
        vy: 0.15 + Math.random() * 0.95,
        size: 1.5 + Math.random() * 2.3,
        alpha: 0.58 + Math.random() * 0.34,
        age: 0,
        maxLife: 440 + Math.random() * 380,
        color: useWhiteDust ? '#E7E4DA' : color || '#2E302D',
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.12,
      })
    }

    if (this.rafId === null) {
      this.lastTickAt = performance.now()
      this.rafId = window.requestAnimationFrame(this.loop)
    }
  }

  private drawSettled(ctx: CanvasRenderingContext2D): void {
    if (this.settled.length === 0) return
    const tf = this.getTransform?.() || { scrollX: 0, scrollY: 0, zoom: 1 }
    for (const s of this.settled) {
      const sx = (s.cx + tf.scrollX) * tf.zoom
      const sy = (s.cy + tf.scrollY) * tf.zoom
      ctx.globalAlpha = s.alpha
      ctx.fillStyle = s.color
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(s.rotation)
      ctx.fillRect(-s.size * 0.5, -s.size * 0.4, s.size, s.size * 0.8)
      ctx.restore()
    }
  }

  public redrawSettled(): void {
    if (!this.canvas || !this.ctx || this.rafId !== null) return
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
    const rect = this.canvas.getBoundingClientRect()
    const targetW = Math.max(1, Math.round(rect.width * dpr))
    const targetH = Math.max(1, Math.round(rect.height * dpr))
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW
      this.canvas.height = targetH
    }
    const ctx = this.ctx
    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, rect.width, rect.height)
    this.drawSettled(ctx)
    ctx.restore()
  }

  private loop = (now: number): void => {
    const dt = Math.min(48, Math.max(8, now - this.lastTickAt))
    this.lastTickAt = now

    if (!this.canvas || !this.ctx) {
      this.rafId = null
      return
    }

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
    const rect = this.canvas.getBoundingClientRect()
    const targetW = Math.max(1, Math.round(rect.width * dpr))
    const targetH = Math.max(1, Math.round(rect.height * dpr))
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW
      this.canvas.height = targetH
    }

    const ctx = this.ctx
    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, rect.width, rect.height)

    // Render settled leftover chalk grains beneath active falling dust
    this.drawSettled(ctx)

    const dtFactor = dt / 16.67
    const alive: ChalkParticle[] = []
    const tf = this.getTransform?.() || { scrollX: 0, scrollY: 0, zoom: 1 }

    for (const p of this.particles) {
      p.age += dt
      if (p.age >= p.maxLife) {
        // Leave a realistic subtle chalk fleck settled on the slate (~22% of flecks)
        if (Math.random() < 0.22) {
          if (this.settled.length >= 260) {
            this.settled.shift()
          }
          this.settled.push({
            cx: p.x / Math.max(0.2, tf.zoom) - tf.scrollX,
            cy: p.y / Math.max(0.2, tf.zoom) - tf.scrollY,
            size: Math.max(1.1, p.size * 0.65),
            alpha: 0.22 + Math.random() * 0.2,
            color: p.color,
            rotation: p.rotation,
          })
        }
        continue
      }
      p.vx *= 0.985
      p.vy += 0.048 * dtFactor
      p.x += p.vx * dtFactor
      p.y += p.vy * dtFactor
      p.rotation += p.vRot * dtFactor

      const progress = p.age / p.maxLife
      const fade = (1 - progress) * (1 - progress)
      ctx.globalAlpha = Math.max(0, p.alpha * fade)
      ctx.fillStyle = p.color
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rotation)
      ctx.fillRect(-p.size * 0.5, -p.size * 0.38, p.size, p.size * 0.78)
      ctx.restore()
      alive.push(p)
    }

    ctx.restore()
    this.particles = alive

    if (this.particles.length > 0 && typeof window !== 'undefined') {
      this.rafId = window.requestAnimationFrame(this.loop)
    } else {
      this.rafId = null
    }
  }

  public clear(keepSettled = false): void {
    this.particles = []
    if (!keepSettled) {
      this.settled = []
    }
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    if (this.canvas && this.ctx) {
      if (keepSettled) {
        this.redrawSettled()
      } else {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
      }
    }
  }
}
