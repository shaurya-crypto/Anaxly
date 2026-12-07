declare module '@met4citizen/talkinghead' {
  import type * as THREE from 'three'

  export interface TalkingHeadOptions {
    ttsEndpoint?: string | null
    lipsyncModules?: string[]
    lipsyncLang?: string
    pcmSampleRate?: number
    audioCtx?: AudioContext | null
    modelPixelRatio?: number
    modelFPS?: number
    modelMovementFactor?: number
    cameraView?: 'full' | 'mid' | 'upper' | 'head'
    cameraDistance?: number
    cameraX?: number
    cameraY?: number
    cameraRotateX?: number
    cameraRotateY?: number
    cameraRotateEnable?: boolean
    cameraPanEnable?: boolean
    cameraZoomEnable?: boolean
    lightAmbientColor?: number | string
    lightAmbientIntensity?: number
    lightDirectColor?: number | string
    lightDirectIntensity?: number
    lightDirectPhi?: number
    lightDirectTheta?: number
    lightSpotColor?: number | string
    lightSpotIntensity?: number
    lightSpotPhi?: number
    lightSpotTheta?: number
    lightSpotDispersion?: number
    avatarMood?: 'neutral' | 'happy' | 'angry' | 'sad' | 'fear' | 'disgust' | 'love' | 'sleep'
    avatarMute?: boolean
    avatarIdleEyeContact?: number
    avatarIdleHeadMove?: number
    avatarSpeakingEyeContact?: number
    avatarSpeakingHeadMove?: number
    avatarListeningEyeContact?: number
    avatarIgnoreCamera?: boolean
    update?: ((dt: number) => void) | null
    [key: string]: unknown
  }

  export interface TalkingHeadAvatarConfig {
    url: string
    body?: 'M' | 'F'
    avatarMood?: 'neutral' | 'happy' | 'angry' | 'sad' | 'fear' | 'disgust' | 'love' | 'sleep'
    lipsyncLang?: string
    baseline?: Record<string, number | number[]>
    retarget?: Record<string, unknown>
    modelDynamicBones?: unknown[]
    avatarIdleEyeContact?: number
    avatarSpeakingEyeContact?: number
    avatarListeningEyeContact?: number
    avatarSpeakingHeadMove?: number
    [key: string]: unknown
  }

  export interface MorphTargetEntry {
    value: number
    newvalue: number | null
    needsUpdate: boolean
    [key: string]: unknown
  }

  export class TalkingHead {
    opt: TalkingHeadOptions
    audioCtx: AudioContext
    audioSpeechGainNode: GainNode
    audioAnalyzerNode: AnalyserNode
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    renderer: THREE.WebGLRenderer
    controls: unknown
    armature: THREE.Object3D | null
    mtAvatar: Record<string, MorphTargetEntry>
    isSpeaking: boolean
    isListening: boolean
    isRunning: boolean
    gesture: Record<string, unknown> | null
    stateName: string

    constructor(node: HTMLElement, opt?: TalkingHeadOptions)
    showAvatar(
      avatar: TalkingHeadAvatarConfig,
      onprogress?: ((ev: ProgressEvent) => void) | null
    ): Promise<void>
    setView(
      view: 'full' | 'mid' | 'upper' | 'head' | null,
      opt?: Record<string, number> | null
    ): void
    setLighting(opt: Record<string, unknown>): void
    setMood(mood: string): void
    lookAtCamera(t: number): void
    lookAhead(t: number): void
    makeEyeContact(t: number): void
    speakWithHands(delay?: number, prob?: number): void
    playGesture(name: string, dur?: number, mirror?: boolean, ms?: number): void
    stopGesture(ms?: number): void
    stopSpeaking(): void
    start(): void
    stop(): void
    render(): void
  }
}

declare module '@/vendor/talkinghead/talkinghead.mjs' {
  export * from '@met4citizen/talkinghead'
}

declare module '@met4citizen/headaudio/modules/headaudio.mjs' {
  export interface HeadAudioOptions {
    visemeMinMs?: number
    visemeRampMs?: number
    visemeEasingSharpness?: number
    visemeMaxs?: number[]
    processorOptions?: Record<string, unknown>
    parameterData?: Record<string, number>
  }

  export class HeadAudio extends AudioWorkletNode {
    onvalue: ((key: string, value: number) => void) | null
    onstarted: ((data: unknown) => void) | null
    onended: ((data: unknown) => void) | null
    constructor(audioCtx: AudioContext, options?: HeadAudioOptions | null)
    loadModel(url: string): Promise<void>
    update(dt: number): void
  }
}
