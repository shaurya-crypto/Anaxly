/**
 * AudioPlayer handles ultra-low-latency streaming PCM playback from Gemini Live.
 * It schedules incoming raw 24kHz PCM chunks sequentially into the Web Audio API timeline,
 * tracks playback completion reliably across multi-turn dialogues, and supports instant interruption.
 */
export class AudioPlayer {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private isOutputMuted: boolean = false;
  private nextStartTime: number = 0;
  private scheduledNodes: AudioBufferSourceNode[] = [];
  private isPlaying: boolean = false;
  private onPlaybackStateChange?: (isPlaying: boolean) => void;
  private turnEndedOnServer: boolean = false;
  private checkDrainTimeout: ReturnType<typeof setTimeout> | null = null;
  private playbackSpeed: number = 1.0;
  private isPausedByUser: boolean = false;

  constructor(onPlaybackStateChange?: (isPlaying: boolean) => void) {
    this.onPlaybackStateChange = onPlaybackStateChange;
  }

  public async init(existingContext?: AudioContext, sampleRate = 24000): Promise<AudioContext> {
    this.isPausedByUser = false;
    if (existingContext && existingContext.state !== "closed") {
      this.audioCtx = existingContext;
    } else if (!this.audioCtx || this.audioCtx.state === "closed") {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxClass({ sampleRate });
    }

    if (!this.analyser && this.audioCtx) {
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.2;

      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.setValueAtTime(this.isOutputMuted ? 0 : 1, this.audioCtx.currentTime);

      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.audioCtx.destination);
    }

    if (this.audioCtx && this.audioCtx.state === "suspended") {
      await this.audioCtx.resume();
    }

    return this.audioCtx;
  }

  /**
   * Mute or unmute speaker output.
   */
  public setOutputMuted(muted: boolean): void {
    this.isOutputMuted = muted;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(muted ? 0 : 1, this.audioCtx.currentTime);
    }
  }

  /**
   * Expose the active Web Audio graph so in-browser avatar lip-sync (HeadAudio)
   * can analyze the exact playback stream without duplicating audio output.
   */
  public getAudioGraph(): {
    audioCtx: AudioContext | null;
    analyser: AnalyserNode | null;
    gainNode: GainNode | null;
  } {
    return {
      audioCtx: this.audioCtx,
      analyser: this.analyser,
      gainNode: this.gainNode,
    };
  }

  /**
   * Pause output by suspending the AudioContext.
   */
  public async pause(): Promise<void> {
    this.isPausedByUser = true;
    if (this.audioCtx && this.audioCtx.state === "running") {
      await this.audioCtx.suspend();
    }
  }

  /**
   * Resume output by resuming the AudioContext.
   */
  public async resume(): Promise<void> {
    this.isPausedByUser = false;
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      await this.audioCtx.resume();
    }
  }

  /**
   * Set real-time voice playback speed (0.75x to 1.3x).
   * Updates currently queued AudioBufferSourceNodes and future scheduled chunks with zero latency.
   */
  public setPlaybackSpeed(speed: number): void {
    const clamped = Math.max(0.75, Math.min(1.3, speed));
    this.playbackSpeed = clamped;
    for (const node of this.scheduledNodes) {
      try {
        node.playbackRate.value = clamped;
      } catch {}
    }
  }

  public getPlaybackSpeed(): number {
    return this.playbackSpeed;
  }

  /**
   * Enqueue a 16-bit PCM chunk for immediate gapless playback.
   */
  public playChunk(pcmData: Int16Array, sampleRate = 24000): void {
    if (!this.audioCtx || !this.analyser) {
      return;
    }

    this.turnEndedOnServer = false;
    if (this.checkDrainTimeout) {
      clearTimeout(this.checkDrainTimeout);
      this.checkDrainTimeout = null;
    }
    // Browser/OS may auto-suspend the context mid-lesson; recover unless the student paused.
    if (this.audioCtx.state === "suspended" && !this.isPausedByUser) {
      void this.audioCtx.resume().catch(() => {});
    }

    // Convert Int16 linear PCM to Float32 [-1.0, 1.0]
    const float32Data = new Float32Array(pcmData.length);
    for (let i = 0; i < pcmData.length; i++) {
      float32Data[i] = pcmData[i] / 32768.0;
    }

    const audioBuffer = this.audioCtx.createBuffer(1, float32Data.length, sampleRate);
    audioBuffer.getChannelData(0).set(float32Data);

    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = this.playbackSpeed;
    source.connect(this.analyser);

    const currentTime = this.audioCtx.currentTime;
    // Schedule seamlessly right after previous chunk, or right now if clock has drifted.
    // Adjust duration by playback speed so chunks tile perfectly without gaps or overlap.
    const adjustedDuration = audioBuffer.duration / Math.max(0.25, this.playbackSpeed);
    const startTime = this.nextStartTime > currentTime ? this.nextStartTime : currentTime + 0.035;
    source.start(startTime);
    this.nextStartTime = startTime + adjustedDuration;

    this.scheduledNodes.push(source);

    if (this.checkDrainTimeout) {
      clearTimeout(this.checkDrainTimeout);
      this.checkDrainTimeout = null;
    }
    this.turnEndedOnServer = false;

    if (!this.isPlaying) {
      this.isPlaying = true;
      this.onPlaybackStateChange?.(true);
    }

    source.onended = () => {
      const idx = this.scheduledNodes.indexOf(source);
      if (idx > -1) {
        this.scheduledNodes.splice(idx, 1);
      }

      // If all scheduled buffers have finished playing
      if (this.scheduledNodes.length === 0) {
        if (this.checkDrainTimeout) clearTimeout(this.checkDrainTimeout);
        // If server has already confirmed generation ended, short drain (50ms) transitions immediately.
        // If server generation is STILL active, allow a 450ms grace period for natural pauses/jitter.
        const drainGraceMs = this.turnEndedOnServer ? 80 : 600;
        this.checkDrainTimeout = setTimeout(() => {
          if (this.scheduledNodes.length === 0) {
            this.isPlaying = false;
            if (this.audioCtx) {
              this.nextStartTime = this.audioCtx.currentTime;
            }
            this.onPlaybackStateChange?.(false);
          }
        }, drainGraceMs);
      }
    };
  }

  /**
   * Called when server indicates turn complete (generation ended).
   */
  public onTurnComplete(): void {
    this.turnEndedOnServer = true;
    if (this.scheduledNodes.length === 0) {
      if (this.checkDrainTimeout) clearTimeout(this.checkDrainTimeout);
      this.checkDrainTimeout = setTimeout(() => {
        if (this.scheduledNodes.length === 0) {
          this.isPlaying = false;
          if (this.audioCtx) {
            this.nextStartTime = this.audioCtx.currentTime;
          }
          this.onPlaybackStateChange?.(false);
        }
      }, 100);
    }
  }

  /**
   * CRITICAL FOR BARGE-IN: Stops all playing/queued audio immediately and resets the clock.
   */
  public stopAndClear(): void {
    if (this.checkDrainTimeout) {
      clearTimeout(this.checkDrainTimeout);
      this.checkDrainTimeout = null;
    }

    for (const node of this.scheduledNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // Node might have already finished
      }
    }
    this.scheduledNodes = [];
    if (this.audioCtx) {
      this.nextStartTime = this.audioCtx.currentTime;
    }
    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    this.turnEndedOnServer = false;
    if (wasPlaying) {
      this.onPlaybackStateChange?.(false);
    }
  }

  /**
   * Returns normalized RMS volume level [0.0, 1.0] for driving reactive UI rings.
   */
  public getVolumeLevel(): number {
    if (!this.analyser || !this.isPlaying) return 0;
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(dataArray);

    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i];
    }
    const avg = sum / dataArray.length;
    return Math.min(1.0, avg / 128.0);
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public isServerTurnActive(): boolean {
    return !this.turnEndedOnServer;
  }

  public async close(): Promise<void> {
    this.stopAndClear();
    if (this.audioCtx && this.audioCtx.state !== "closed") {
      try {
        await this.audioCtx.close();
      } catch {
        // Ignore close error
      }
      this.audioCtx = null;
    }
  }
}
