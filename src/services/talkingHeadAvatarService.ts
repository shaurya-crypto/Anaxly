import * as THREE from 'three'
import type { TalkingHead, TalkingHeadAvatarConfig } from '@met4citizen/talkinghead'
import type { HeadAudio } from '@met4citizen/headaudio/modules/headaudio.mjs'
import { resolveAvatarIdForVoice } from '@/lib/voiceAndLanguageConfig'
import { cdnAssetUrl } from '@/lib/cdnUrl'

export type TalkingHeadStatus = 'idle' | 'loading' | 'ready' | 'fallback' | 'error'

export interface TalkingHeadPreset {
  id: string
  name: string
  url: string
  body: 'M' | 'F'
  avatarMood: 'neutral' | 'happy'
  cleanShirtMaterial: boolean
  config: Omit<TalkingHeadAvatarConfig, 'url' | 'body' | 'avatarMood'>
}

export const DEFAULT_TEACHER_AVATAR_ID = '80459b57-2d66-4ca7-8682-59e1c649bc53'

export const TALKING_HEAD_AVATARS: Record<string, TalkingHeadPreset> = {
  // Primary Default: Photorealistic AvatarSDK male teacher with full ARKit + Oculus visemes & Mixamo hand rig
  '80459b57-2d66-4ca7-8682-59e1c649bc53': {
    id: '80459b57-2d66-4ca7-8682-59e1c649bc53',
    name: 'Prof. Vikram Raman',
    url: cdnAssetUrl('/avatars/teacher-male-realistic.glb'),
    body: 'M',
    avatarMood: 'neutral',
    cleanShirtMaterial: true,
    config: {
      lipsyncLang: 'en',
      retarget: {
        Neck: { z: -0.01, rx: -0.15 },
        Neck1: { z: -0.01, rx: -0.15 },
        Neck2: { z: -0.01, rx: -0.15 },
        LeftShoulder: { rz: -0.3 },
        RightShoulder: { rz: 0.3 },
        scaleToEyesLevel: 1.0,
        origin: { y: -0.1 },
      },
      baseline: {
        headRotateX: -0.03,
        eyeBlinkLeft: 0.06,
        eyeBlinkRight: 0.06,
      },
      avatarIdleEyeContact: 0.65,
      avatarSpeakingEyeContact: 0.88,
      avatarListeningEyeContact: 0.85,
      avatarSpeakingHeadMove: 0.58,
    },
  },
  // Secondary Male Teacher: Classic Academic Professor with glasses & knitwear
  'a6d08e06-038a-4b32-84ae-b02e0f0f1140': {
    id: 'a6d08e06-038a-4b32-84ae-b02e0f0f1140',
    name: 'Prof. Marcus Chen',
    url: cdnAssetUrl('/avatars/teacher-male-professor.glb'),
    body: 'M',
    avatarMood: 'neutral',
    cleanShirtMaterial: false,
    config: {
      lipsyncLang: 'en',
      baseline: {
        headRotateX: -0.02,
        eyeBlinkLeft: 0.05,
        eyeBlinkRight: 0.05,
      },
      avatarIdleEyeContact: 0.65,
      avatarSpeakingEyeContact: 0.88,
      avatarListeningEyeContact: 0.85,
      avatarSpeakingHeadMove: 0.58,
    },
  },
  // Female Teachers (matched when female voice like Leda/Aoede/Kore is selected)
  '20cfe7d7-cfd7-43ee-9301-72a7c7056eaf': {
    id: '20cfe7d7-cfd7-43ee-9301-72a7c7056eaf',
    name: 'Dr. Elena Rostova',
    url: cdnAssetUrl('/avatars/teacher-female-realistic.glb'),
    body: 'F',
    avatarMood: 'neutral',
    cleanShirtMaterial: false,
    config: {
      lipsyncLang: 'en',
      retarget: {
        Hips: { y: 0.03 },
        Spine: { y: 0.02 },
        Spine1: { y: 0.02, z: 0.01 },
        Spine2: { y: 0.02, z: 0.01 },
        Neck: { z: 0.02, y: 0.01 },
        Head: { z: 0.02 },
        LeftShoulder: { rx: -0.5 },
        RightShoulder: { rx: -0.5 },
        scaleToHipsLevel: 1.0,
      },
      baseline: {
        headRotateX: -0.05,
        eyeBlinkLeft: 0.15,
        eyeBlinkRight: 0.15,
      },
      avatarIdleEyeContact: 0.65,
      avatarSpeakingEyeContact: 0.88,
      avatarListeningEyeContact: 0.85,
      avatarSpeakingHeadMove: 0.58,
    },
  },
  'd9c96b08-b2ca-48ef-b458-5c4471d9fe09': {
    id: 'd9c96b08-b2ca-48ef-b458-5c4471d9fe09',
    name: 'Prof. Sarah Jenkins',
    url: cdnAssetUrl('/avatars/teacher-female-realistic.glb'),
    body: 'F',
    avatarMood: 'neutral',
    cleanShirtMaterial: false,
    config: {
      lipsyncLang: 'en',
      retarget: {
        Hips: { y: 0.03 },
        Spine: { y: 0.02 },
        Spine1: { y: 0.02, z: 0.01 },
        Spine2: { y: 0.02, z: 0.01 },
        Neck: { z: 0.02, y: 0.01 },
        Head: { z: 0.02 },
        LeftShoulder: { rx: -0.5 },
        RightShoulder: { rx: -0.5 },
        scaleToHipsLevel: 1.0,
      },
      baseline: {
        headRotateX: -0.05,
        eyeBlinkLeft: 0.15,
        eyeBlinkRight: 0.15,
      },
      avatarIdleEyeContact: 0.65,
      avatarSpeakingEyeContact: 0.88,
      avatarListeningEyeContact: 0.85,
      avatarSpeakingHeadMove: 0.58,
    },
  },
}

export function resolveTalkingHeadPreset(
  avatarId?: string | null,
  voiceName?: string | null
): TalkingHeadPreset {
  const effectiveId = voiceName
    ? resolveAvatarIdForVoice(voiceName, avatarId)
    : (avatarId || '').trim()
  return TALKING_HEAD_AVATARS[effectiveId] || TALKING_HEAD_AVATARS[DEFAULT_TEACHER_AVATAR_ID]
}

// Track registered AudioWorklets per AudioContext so reconnects or remounts never throw DOMException
const registeredWorkletContexts = new WeakSet<AudioContext>()

const VISEME_FALLBACK_KEYS = [
  'viseme_aa',
  'viseme_O',
  'viseme_E',
  'viseme_I',
  'viseme_U',
  'viseme_FF',
  'viseme_PP',
] as const

const TEACHER_GESTURE_SEQUENCE: Array<{ name: string; dur: number; mirror: boolean }> = [
  { name: 'side', dur: 1.9, mirror: false },
  { name: 'index', dur: 1.8, mirror: true },
  { name: 'side', dur: 2.0, mirror: true },
  { name: 'index', dur: 1.7, mirror: false },
  { name: 'ok', dur: 1.6, mirror: false },
]

/**
 * Computes fast normalized amplitude [0..1] and spectral brightness proxy (ZCR) [0..1]
 * from a 16-bit PCM speech chunk for zero-latency viseme shaping prior to / alongside HeadAudio MFCC.
 */
export function analyzePcm16SpeechFrame(pcm16: Int16Array): { energy: number; brightness: number } {
  if (!pcm16 || pcm16.length === 0) {
    return { energy: 0, brightness: 0 }
  }
  let sumSq = 0
  let zeroCrossings = 0
  let prev = pcm16[0]
  const stride = pcm16.length > 1024 ? 2 : 1
  let count = 0

  for (let i = 0; i < pcm16.length; i += stride) {
    const sample = pcm16[i]
    const norm = sample / 32768
    sumSq += norm * norm
    if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) {
      zeroCrossings++
    }
    prev = sample
    count++
  }

  const rms = Math.sqrt(sumSq / Math.max(1, count))
  // Typical speech RMS ranges from 0.02 to 0.28
  const energy = Math.max(0, Math.min(1, (rms - 0.012) / 0.19))
  const zcr = zeroCrossings / Math.max(1, count)
  const brightness = Math.max(0, Math.min(1, zcr / 0.25))
  return { energy, brightness }
}

/**
 * Controller encapsulating a realistic 3D TalkingHead male teacher avatar,
 * real-time HeadAudio MFCC lip-sync (plus zero-latency spectral fallback),
 * studio three-point lighting, and natural Socratic teacher hand gestures.
 */
export class TalkingHeadAvatarController {
  private head: TalkingHead | null = null
  private headAudio: HeadAudio | null = null
  private headAudioReady = false
  private attachedSourceNode: AudioNode | null = null
  private attachingAudio = false

  private status: TalkingHeadStatus = 'idle'
  private onStatusChange?: (status: TalkingHeadStatus, error?: string) => void
  private activeAvatarId: string = DEFAULT_TEACHER_AVATAR_ID
  private extraLights: THREE.Object3D[] = []
  private isDisposed = false
  private isInitializing = false

  // Speaking & pedagogical gesture state
  private isSpeaking = false
  private gestureIndex = 0
  private lastGestureAt = 0
  private lastPhraseStartedAt = 0
  private lastSpeechChunkAt = 0
  private headAudioActiveAt = 0

  // Fallback envelope state (smoothly transitions to 0 when HeadAudio is driving)
  private fallbackEnergy = 0
  private fallbackBrightness = 0
  private smoothEnergy = 0
  private smoothBrightness = 0
  private fallbackApplied = false

  constructor(onStatusChange?: (status: TalkingHeadStatus, error?: string) => void) {
    this.onStatusChange = onStatusChange
  }

  public getStatus(): TalkingHeadStatus {
    return this.status
  }

  private setStatus(status: TalkingHeadStatus, error?: string): void {
    this.status = status
    this.onStatusChange?.(status, error)
  }

  public async init(container: HTMLElement, avatarId?: string, voiceName?: string | null): Promise<void> {
    const preset = resolveTalkingHeadPreset(avatarId, voiceName)
    const targetId = preset.id
    if (this.isDisposed || this.isInitializing) return
    if (this.head && this.activeAvatarId === targetId && this.status === 'ready') {
      return
    }

    this.isInitializing = true
    this.activeAvatarId = targetId
    this.setStatus('loading')

    try {
      // Tear down prior avatar instance cleanly if switching avatars
      if (this.head) {
        this.teardownSceneOnly()
      }

      const { TalkingHead } = await import('@/vendor/talkinghead/talkinghead.mjs')
      if (this.isDisposed || !container.isConnected) {
        return
      }

      const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1

      const head = new TalkingHead(container, {
        ttsEndpoint: null,
        lipsyncModules: [],
        lipsyncLang: 'en',
        modelPixelRatio: pixelRatio,
        modelFPS: 30,
        modelMovementFactor: 0.9,
        cameraView: 'upper',
        cameraDistance: -1.15,
        cameraY: 0.12,
        cameraRotateEnable: false,
        cameraPanEnable: false,
        cameraZoomEnable: false,
        avatarMood: preset.avatarMood,
        avatarIdleEyeContact: 0.65,
        avatarIdleHeadMove: 0.42,
        avatarSpeakingEyeContact: 0.88,
        avatarSpeakingHeadMove: 0.55,
        avatarListeningEyeContact: 0.85,
        // Balanced studio key + zero frontal hotspot (RoomEnvironment provides IBL; excess light bleaches skin white)
        lightAmbientColor: 0xffe8d6,
        lightAmbientIntensity: 0.22,
        lightDirectColor: 0xfff2e4,
        lightDirectIntensity: 0.95,
        lightDirectPhi: 1.05,
        lightDirectTheta: 0.55,
        lightSpotColor: 0xffffff,
        lightSpotIntensity: 0,
        lightSpotPhi: 0.95,
        lightSpotTheta: 2.85,
        lightSpotDispersion: 0.95,
      })

      head.opt.update = (dt: number) => this.onAnimationTick(dt)
      this.head = head

      await head.showAvatar({
        url: preset.url,
        body: preset.body,
        avatarMood: preset.avatarMood,
        ...preset.config,
      })

      if (this.isDisposed) {
        this.teardownSceneOnly()
        return
      }

      this.enhanceRenderingRealism(head, preset)
      head.setView('upper', { cameraDistance: -1.15, cameraY: 0.12 })
      head.lookAtCamera(1200)

      this.setStatus('ready')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize TalkingHead 3D avatar'
      console.warn('[TalkingHeadAvatar] Fallback triggered:', msg)
      this.setStatus('fallback', msg)
    } finally {
      this.isInitializing = false
    }
  }

  /**
   * Upgrades PBR studio lighting, exposure, texture filtering, and replaces promotional shirt branding
   * with a clean dark academic knit texture while preserving fabric normal maps and realistic skin textures.
   */
  private enhanceRenderingRealism(head: TalkingHead, preset: TalkingHeadPreset): void {
    try {
      if (head.renderer) {
        head.renderer.toneMapping = THREE.ACESFilmicToneMapping
        head.renderer.toneMappingExposure = 0.88
      }

      if (head.scene) {
        ;(head.scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 0.42

        // Soft cool fill light on opposite side for gentle facial depth without bleaching skin tones
        const fillLight = new THREE.DirectionalLight(0xdbe8ff, 0.32)
        fillLight.position.set(-2.0, 1.15, 1.8)
        head.scene.add(fillLight)
        this.extraLights.push(fillLight)

        // Subtle rear rim light to separate shoulders & hair crisply against white background
        const rimLight = new THREE.DirectionalLight(0xffffff, 0.55)
        rimLight.position.set(0.35, 1.9, -2.4)
        head.scene.add(rimLight)
        this.extraLights.push(rimLight)

        // Gentle sky-to-warm bounce under chin
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x4a3b32, 0.26)
        head.scene.add(hemiLight)
        this.extraLights.push(hemiLight)
      }

      const maxAniso = head.renderer?.capabilities?.getMaxAnisotropy?.() || 4
      const targetAniso = Math.min(8, maxAniso)

      head.armature?.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of materials) {
          if (!mat) continue
          const stdMat = mat as THREE.MeshStandardMaterial
          const isEye = /eye|eyeball|cornea/i.test(stdMat.name || '')
          const isSkin = /head|skin|body/i.test(stdMat.name || '')

          if (stdMat.envMapIntensity !== undefined) {
            stdMat.envMapIntensity = isEye ? 0.85 : 0.35
          }

          if (isEye && !stdMat.roughnessMap) {
            stdMat.roughness = 0.14
          } else if (isSkin && !stdMat.roughnessMap && stdMat.roughness >= 0.9) {
            stdMat.roughness = 0.58
          }

          if (/eyelash/i.test(stdMat.name || '')) {
            stdMat.color = new THREE.Color(0x161414)
          }

          if (preset.cleanShirtMaterial && stdMat.name === 'outfit_top') {
            // Replace third-party sample shirt logo map with clean academic slate knitwear while keeping cloth weave normals
            stdMat.map = null
            stdMat.color = new THREE.Color('#1e293b')
            stdMat.roughness = 0.86
            stdMat.metalness = 0.02
            stdMat.envMapIntensity = 0.25
            stdMat.needsUpdate = true
          }

          const maps = [stdMat.map, stdMat.normalMap, stdMat.roughnessMap]
          for (const tex of maps) {
            if (tex) {
              tex.anisotropy = targetAniso
              tex.needsUpdate = true
            }
          }
        }
      })
    } catch (e) {
      console.warn('[TalkingHeadAvatar] Non-fatal studio enhancement warning:', e)
    }
  }

  /**
   * Connects the AudioWorklet-based HeadAudio MFCC viseme detector to an active Web Audio node
   * (typically AudioPlayer's analyser) without interfering with speaker output.
   */
  public async attachAudioSource(audioCtx: AudioContext | null, sourceNode: AudioNode | null): Promise<void> {
    if (this.isDisposed || !audioCtx || !sourceNode) return
    if (this.attachedSourceNode === sourceNode && this.headAudioReady) return
    if (this.attachingAudio) return

    this.attachingAudio = true
    try {
      if (!registeredWorkletContexts.has(audioCtx)) {
        await audioCtx.audioWorklet.addModule('/headaudio/headworklet.min.mjs')
        registeredWorkletContexts.add(audioCtx)
      }

      if (this.isDisposed) return

      const { HeadAudio } = await import('@met4citizen/headaudio/modules/headaudio.mjs')
      const headAudio = new HeadAudio(audioCtx, {
        visemeMinMs: 95,
        visemeRampMs: 75,
        visemeEasingSharpness: 5,
        parameterData: {
          vadGateActiveDb: -44,
          vadGateInactiveDb: -56,
          vadGateActiveMs: 12,
          vadGateInactiveMs: 25,
        },
      })

      await headAudio.loadModel('/headaudio/model-en-mixed.bin')
      if (this.isDisposed) {
        headAudio.disconnect()
        return
      }

      sourceNode.connect(headAudio)

      headAudio.onvalue = (key: string, value: number) => {
        if (!this.head?.mtAvatar) return
        const target = this.head.mtAvatar[key]
        if (target) {
          target.newvalue = value
          target.needsUpdate = true
        }
        if (key !== 'viseme_sil' && value > 0.04) {
          this.headAudioActiveAt = performance.now()
        }
      }

      headAudio.onstarted = () => {
        this.headAudioActiveAt = performance.now()
        const now = performance.now()
        if (now - this.lastPhraseStartedAt > 320 && this.head) {
          this.lastPhraseStartedAt = now
          this.head.lookAtCamera(650)
          this.performNaturalTeacherGesture(now)
        }
      }

      headAudio.onended = () => {
        this.lastPhraseStartedAt = performance.now()
      }

      if (this.headAudio) {
        try {
          this.headAudio.disconnect()
        } catch {}
      }

      this.headAudio = headAudio
      this.attachedSourceNode = sourceNode
      this.headAudioReady = true
    } catch (err) {
      console.warn('[TalkingHeadAvatar] HeadAudio init fallback active:', err)
      this.headAudioReady = false
    } finally {
      this.attachingAudio = false
    }
  }

  /**
   * Feeds streamed 24kHz PCM16 speech audio stats to maintain immediate viseme responsiveness
   * and trigger natural teacher gestures even before HeadAudio finishes warming up.
   */
  public feedAudioChunk(pcm16: Int16Array, _sampleRate: number): void {
    if (this.isDisposed || !pcm16 || pcm16.length === 0) return
    const { energy, brightness } = analyzePcm16SpeechFrame(pcm16)
    this.fallbackEnergy = Math.max(this.fallbackEnergy * 0.4, energy)
    this.fallbackBrightness = brightness
    if (energy > 0.06) {
      this.lastSpeechChunkAt = performance.now()
    }
  }

  /**
   * Synchronizes the avatar's pedagogical state (speaking vs listening/idle)
   * to drive authentic teacher eye focus, hand gestures, and relaxed listening posture.
   */
  public setSpeakingState(speaking: boolean): void {
    if (this.isDisposed) return
    const changed = this.isSpeaking !== speaking
    this.isSpeaking = speaking

    if (!this.head) return
    this.head.isSpeaking = speaking

    if (speaking && changed) {
      this.head.lookAtCamera(650)
      this.performNaturalTeacherGesture(performance.now())
    } else if (!speaking && changed) {
      this.fallbackEnergy = 0
      this.head.stopGesture(650)
      this.head.lookAtCamera(1100)
    }
  }

  public setTeacherMood(mood: 'neutral' | 'happy'): void {
    if (this.head && !this.isDisposed) {
      this.head.setMood(mood)
    }
  }

  /**
   * Triggered on student barge-in or speech interruption: stops ongoing hand gestures immediately,
   * resets viseme mouth aperture cleanly, and yields floor with attentive eye contact.
   */
  public interrupt(): void {
    this.isSpeaking = false
    this.fallbackEnergy = 0
    this.smoothEnergy = 0
    if (!this.head) return

    this.head.isSpeaking = false
    this.head.stopGesture(450)
    this.clearFallbackVisemes()
    this.head.lookAtCamera(1200)
  }

  private performNaturalTeacherGesture(now: number): void {
    if (!this.head || !this.isSpeaking) return
    // Respect minimum cooldown so teacher arms flow calmly rather than jittering
    if (now - this.lastGestureAt < 2300) return
    this.lastGestureAt = now

    // Alternate natural conversational two-hand IK emphasis with curated teaching hand gestures
    if (this.gestureIndex % 2 === 0 && !this.head.gesture) {
      this.head.speakWithHands(0, 1.0)
    } else {
      const next = TEACHER_GESTURE_SEQUENCE[this.gestureIndex % TEACHER_GESTURE_SEQUENCE.length]
      this.head.playGesture(next.name, next.dur, next.mirror, 850)
    }
    this.gestureIndex++
  }

  private onAnimationTick(dt: number): void {
    if (this.isDisposed || !this.head) return

    const now = performance.now()
    if (this.headAudio && this.headAudioReady) {
      try {
        this.headAudio.update(dt)
      } catch {}
    }

    // Sustain calm periodic hand movement during extended teacher explanations
    if (this.isSpeaking && now - this.lastGestureAt > 3100) {
      this.performNaturalTeacherGesture(now)
    }

    // Apply low-latency spectral envelope visemes whenever HeadAudio is not yet emitting
    const headAudioFresh = this.headAudioReady && now - this.headAudioActiveAt < 240
    const recentChunk = now - this.lastSpeechChunkAt < 220

    if (!headAudioFresh && (this.isSpeaking || recentChunk)) {
      const decayTarget = recentChunk ? this.fallbackEnergy : 0
      const alpha = Math.min(1, dt / 48)
      this.smoothEnergy += (decayTarget - this.smoothEnergy) * alpha
      this.smoothBrightness += (this.fallbackBrightness - this.smoothBrightness) * alpha

      if (this.smoothEnergy > 0.03) {
        this.applySpectralEnvelopeVisemes(this.smoothEnergy, this.smoothBrightness)
        this.fallbackApplied = true
      } else if (this.fallbackApplied) {
        this.clearFallbackVisemes()
      }
    } else {
      this.fallbackEnergy *= 0.85
      this.smoothEnergy *= 0.82
      if (this.fallbackApplied && !headAudioFresh) {
        this.clearFallbackVisemes()
      }
    }
  }

  private applySpectralEnvelopeVisemes(energy: number, brightness: number): void {
    const mt = this.head?.mtAvatar
    if (!mt) return

    const open = Math.min(0.62, energy * 0.58)
    const round = Math.min(0.42, (1 - brightness) * energy * 0.46)
    const spread = Math.min(0.45, brightness * energy * 0.5)
    const fricative = Math.min(0.28, Math.max(0, brightness - 0.55) * energy * 0.55)

    const setMorph = (key: string, val: number) => {
      if (mt[key]) {
        mt[key].newvalue = val
        mt[key].needsUpdate = true
      }
    }

    setMorph('viseme_aa', open)
    setMorph('viseme_O', round)
    setMorph('viseme_E', spread * 0.85)
    setMorph('viseme_I', spread * 0.55)
    setMorph('viseme_FF', fricative)
    setMorph('viseme_PP', energy < 0.08 ? 0.18 : 0)
  }

  private clearFallbackVisemes(): void {
    this.fallbackApplied = false
    const mt = this.head?.mtAvatar
    if (!mt) return
    for (const key of VISEME_FALLBACK_KEYS) {
      if (mt[key]) {
        mt[key].newvalue = 0
        mt[key].needsUpdate = true
      }
    }
  }

  private teardownSceneOnly(): void {
    if (this.headAudio) {
      try {
        this.headAudio.disconnect()
      } catch {}
      this.headAudio = null
      this.headAudioReady = false
      this.attachedSourceNode = null
    }

    const head = this.head
    this.head = null
    if (!head) return

    try {
      head.stop()
      const obs = (head as unknown as { resizeobserver?: ResizeObserver }).resizeobserver
      obs?.disconnect?.()

      for (const obj of this.extraLights) {
        head.scene?.remove(obj)
      }
      this.extraLights = []

      head.scene?.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.geometry) {
          mesh.geometry.dispose()
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) {
            m?.dispose?.()
          }
        }
      })

      if (head.renderer) {
        head.renderer.dispose()
        const canvas = head.renderer.domElement
        canvas?.parentElement?.removeChild(canvas)
      }
    } catch (e) {
      console.warn('[TalkingHeadAvatar] Cleanup warning:', e)
    }
  }

  public dispose(): void {
    if (this.isDisposed) return
    this.isDisposed = true
    this.isSpeaking = false
    this.teardownSceneOnly()
  }
}
