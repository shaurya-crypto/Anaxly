"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { ConnectionState, TranscriptItem, GeminiVoice } from "@/types/liveSession";
import { AudioPlayer } from "@/services/audioPlayer";
import { AudioStreamer } from "@/services/audioStreamer";
import { GeminiLiveClient, LiveAvatarConfig } from "@/services/geminiWebSocket";
import { PedagogicalStateManager } from "@/services/pedagogicalStateManager";
import { stripSpeechControlArtifacts } from "@/components/whiteboard/chalkboardTypography";

export function useGeminiLive() {
  const [connectionState, setConnectionState] = useState<ConnectionState>("IDLE");
  const pedagogicalStateManager = useRef(new PedagogicalStateManager());
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const teacherVolumeRef = useRef(0);
  const userVolumeRef = useRef(0);
  const [selectedVoice, setSelectedVoice] = useState<GeminiVoice>("Sola");
  const [latestVideoFrame, setLatestVideoFrame] = useState<string | null>(null);
  const [videoMimeType, setVideoMimeType] = useState<string>("image/jpeg");
  const [studentProfile, setStudentProfile] = useState<any>(null);
  const [activeHighlight, setActiveHighlight] = useState<{ text: string; color?: string; timestamp: number } | null>(null);
  const highlightTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const audioPlayerRef = useRef<AudioPlayer | null>(null);
  const audioStreamerRef = useRef<AudioStreamer | null>(null);
  const geminiClientRef = useRef<GeminiLiveClient | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const isMutedRef = useRef(false);
  const transcriptsRef = useRef<TranscriptItem[]>([]);
  const connectionStateRef = useRef<ConnectionState>("IDLE");
  const lockedVoiceRef = useRef<GeminiVoice | null>(null);
  const resumptionHandleRef = useRef<string | null>(null);
  const tokenCacheRef = useRef<{
    token: string;
    config: any;
    mintedAt: number;
    consumed: boolean;
  } | null>(null);
  const isManualEndRef = useRef<boolean>(false);
  const sessionGenerationRef = useRef<number>(0);
  const endCallRef = useRef<() => void>(() => {});
  const transparentReconnectAttemptsRef = useRef<number>(0);
  const transparentReconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isTransparentReconnectingRef = useRef<boolean>(false);
  const thinkingDisabledRef = useRef<boolean>(false);
  const suppressStaleTurnAudioRef = useRef<boolean>(false);
  const staleAudioSuppressTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clearTurnAudioSuppression = useCallback(() => {
    suppressStaleTurnAudioRef.current = false;
    if (staleAudioSuppressTimerRef.current) {
      clearTimeout(staleAudioSuppressTimerRef.current);
      staleAudioSuppressTimerRef.current = null;
    }
  }, []);

  const beginTurnAudioSuppression = useCallback(() => {
    suppressStaleTurnAudioRef.current = true;
    if (staleAudioSuppressTimerRef.current) {
      clearTimeout(staleAudioSuppressTimerRef.current);
    }
    staleAudioSuppressTimerRef.current = setTimeout(() => {
      suppressStaleTurnAudioRef.current = false;
      staleAudioSuppressTimerRef.current = null;
    }, 450);
  }, []);
  const activeSessionOptionsRef = useRef<{
    voiceOverride?: GeminiVoice;
    systemInstructionOverride?: string;
    kickoffPrompt?: string;
    onChalkboardToolCall?: (action: string, content: any, color?: string) => any;
    onVisualAction?: (action: string, params: Record<string, any>) => void;
    avatarConfig?: LiveAvatarConfig;
    onAudioOutputChunk?: (pcm16: Int16Array, sampleRate: number) => void;
    onSpeechInterrupted?: () => void;
    languageOptions?: {
      preferredLanguage?: string;
      supportedLanguages?: string[];
      languageCode?: string;
    };
    onGetBoardContent?: () => string;
    onHighlightText?: (text: string, target?: string, color?: string) => void;
    onUserTranscript?: (text: string) => void;
    initialImage?: { base64Data: string; mimeType: string; caption?: string } | null;
    enforceTeachBeforeQuestion?: boolean;
    initialConceptFoundationReady?: boolean;
  } | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
    geminiClientRef.current?.setStudentMicMuted(isMuted);
  }, [isMuted]);

  useEffect(() => {
    transcriptsRef.current = transcripts;
    geminiClientRef.current?.setRecentTranscriptHistory(transcripts.slice(-6));
  }, [transcripts]);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  // Volume visualizer loop writing directly to refs to eliminate 60-120fps component re-render thrashing
  const startVolumeLoop = useCallback(() => {
    const loop = () => {
      if (audioPlayerRef.current) {
        teacherVolumeRef.current = audioPlayerRef.current.getVolumeLevel();
      } else {
        teacherVolumeRef.current = 0;
      }
      if (audioStreamerRef.current && !isMutedRef.current) {
        userVolumeRef.current = audioStreamerRef.current.getMicVolume();
      } else {
        userVolumeRef.current = 0;
      }
      animationFrameRef.current = requestAnimationFrame(loop);
    };
    animationFrameRef.current = requestAnimationFrame(loop);
  }, []);

  const stopVolumeLoop = useCallback(() => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    teacherVolumeRef.current = 0;
    userVolumeRef.current = 0;
  }, []);

  const pendingTranscriptsRef = useRef<{ text: string; sender: "user" | "teacher" }[]>([]);
  const transcriptFlushTimerRef = useRef<NodeJS.Timeout | null>(null);

  const flushTranscripts = useCallback(() => {
    if (transcriptFlushTimerRef.current) {
      clearTimeout(transcriptFlushTimerRef.current);
      transcriptFlushTimerRef.current = null;
    }
    const queue = pendingTranscriptsRef.current;
    if (queue.length === 0) return;
    pendingTranscriptsRef.current = [];

    setTranscripts((prev) => {
      let updated = [...prev];
      for (const item of queue) {
        const cleanChunk = stripSpeechControlArtifacts(item.text);
        if (!cleanChunk) continue;
        const last = updated[updated.length - 1];
        if (last && last.sender === item.sender && Date.now() - last.timestamp < 3500) {
          const combined = stripSpeechControlArtifacts(`${last.text} ${cleanChunk}`);
          if (!combined) continue;
          updated[updated.length - 1] = {
            ...last,
            text: combined,
            id: `${last.id.split('_')[0]}_${Date.now()}`,
          };
        } else {
          updated = [
            ...updated.slice(-8),
            { id: `${Math.random().toString(36).substring(7)}_${Date.now()}`, sender: item.sender, text: cleanChunk, timestamp: Date.now() },
          ];
        }
      }
      return updated;
    });
  }, []);

  const addTranscript = useCallback((text: string, sender: "user" | "teacher") => {
    pendingTranscriptsRef.current.push({ text, sender });
    if (!transcriptFlushTimerRef.current) {
      transcriptFlushTimerRef.current = setTimeout(flushTranscripts, 150);
    }
  }, [flushTranscripts]);

  const fetchSessionConfig = useCallback(async (forceFresh = false, isReconnect = false) => {
    const cached = tokenCacheRef.current;
    if (
      !forceFresh &&
      cached &&
      !cached.consumed &&
      Date.now() - cached.mintedAt < 45000
    ) {
      return cached.config;
    }
    const routeModuleId =
      typeof window !== "undefined"
        ? window.location.pathname.match(/\/class\/([^/?#]+)/)?.[1] || ""
        : "";
    const routeToolSlug =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("tool")?.trim() || ""
        : "";
    const sessionParams = new URLSearchParams();
    if (routeModuleId) sessionParams.set("moduleId", routeModuleId);
    if (routeToolSlug) sessionParams.set("tool", routeToolSlug);
    if (isReconnect) sessionParams.set("reconnect", "1");
    const sessionUrl = sessionParams.toString()
      ? `/api/session?${sessionParams.toString()}`
      : "/api/session";
    const res = await fetch(sessionUrl);
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const err: Error & { nonRetriable?: boolean; reason?: string } = new Error(
        errJson.error || "Failed to initialize live session configuration"
      );
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        err.nonRetriable = true;
        err.reason = errJson.reason;
      }
      throw err;
    }
    const config = await res.json();
    tokenCacheRef.current = {
      token: config.token || config.apiKey,
      config,
      mintedAt: Date.now(),
      consumed: false,
    };
    return config;
  }, []);

  const connectClientInstance = useCallback(
    async (
      config: any,
      opts: NonNullable<typeof activeSessionOptionsRef.current>,
      isResuming: boolean,
      generation?: number
    ) => {
      const targetGeneration = generation ?? sessionGenerationRef.current;
      if (isManualEndRef.current || targetGeneration !== sessionGenerationRef.current) {
        return;
      }

      if (geminiClientRef.current) {
        try {
          geminiClientRef.current.disconnect({ preserveResumption: isResuming });
        } catch {}
        geminiClientRef.current = null;
      }

      if (config.studentProfile) {
        setStudentProfile(config.studentProfile);
      }

      const activeVoice = (opts.voiceOverride ||
        lockedVoiceRef.current ||
        selectedVoice ||
        config.voiceName ||
        "Sola") as GeminiVoice;
      lockedVoiceRef.current = activeVoice;
      if (activeVoice !== selectedVoice) {
        setSelectedVoice(activeVoice);
      }
      console.log("[useGeminiLive] Locked active voice for live session:", activeVoice);

      const triggerTransparentReconnect = (reasonLabel: string) => {
        if (isManualEndRef.current || isTransparentReconnectingRef.current) return;
        if (geminiClientRef.current?.isPaused()) {
          console.log(`[useGeminiLive] Socket closed while student paused (${reasonLabel}); will reconnect cleanly on resume.`);
          return;
        }
        if (transparentReconnectAttemptsRef.current >= 5) {
          console.warn(`[useGeminiLive] Max transparent reconnect attempts reached after ${reasonLabel}. Preserving workspace for manual resume.`);
          setConnectionState("ERROR");
          return;
        }
        isTransparentReconnectingRef.current = true;
        transparentReconnectAttemptsRef.current += 1;
        const attemptNum = transparentReconnectAttemptsRef.current;
        if (attemptNum >= 2) {
          // Avoid retrying indefinitely with a potentially stale server resumption handle
          resumptionHandleRef.current = null;
        }
        const delayMs = attemptNum === 1 ? 350 : attemptNum === 2 ? 1000 : attemptNum === 3 ? 2000 : attemptNum === 4 ? 3500 : 5000;
        console.log(`[useGeminiLive] Transparent reconnect scheduled (${reasonLabel}, attempt ${attemptNum}/5) keeping AudioStreamer alive...`);

        if (geminiClientRef.current) {
          geminiClientRef.current.disconnect({ preserveResumption: true });
          geminiClientRef.current = null;
        }

        if (transparentReconnectTimerRef.current) {
          clearTimeout(transparentReconnectTimerRef.current);
        }
        transparentReconnectTimerRef.current = setTimeout(async () => {
          if (isManualEndRef.current) {
            isTransparentReconnectingRef.current = false;
            return;
          }
          try {
            const freshConfig = await fetchSessionConfig(true, true);
            const savedOpts = activeSessionOptionsRef.current;
            if (!savedOpts || isManualEndRef.current) {
              isTransparentReconnectingRef.current = false;
              return;
            }
            // Clear reconnecting lock before connect so onError/onClose from this attempt can schedule the next retry instead of deadlocking
            isTransparentReconnectingRef.current = false;
            await connectClientInstance(freshConfig, savedOpts, true, targetGeneration);
          } catch (reconnErr: any) {
            console.warn("[useGeminiLive] Transparent reconnect attempt failed:", reconnErr);
            isTransparentReconnectingRef.current = false;
            if (!reconnErr?.nonRetriable && transparentReconnectAttemptsRef.current < 5 && !isManualEndRef.current) {
              triggerTransparentReconnect("retry");
            } else {
              if (reconnErr?.nonRetriable) {
                setErrorMessage(reconnErr.message || "Live session access paused.");
              }
              setConnectionState("ERROR");
            }
          }
        }, delayMs);
      };

      if (tokenCacheRef.current) {
        tokenCacheRef.current.consumed = true;
      }

      const client = new GeminiLiveClient(
        config.token || config.apiKey,
        {
          onSetupComplete: () => {
            if (targetGeneration !== sessionGenerationRef.current || geminiClientRef.current !== client) {
              try { client.disconnect(); } catch {}
              return;
            }
            clearTurnAudioSuppression();
            isTransparentReconnectingRef.current = false;
            transparentReconnectAttemptsRef.current = 0;
            setConnectionState("CONNECTED");
            const effectiveHandle = client.getResumptionHandle();
            const shouldKickoff = !effectiveHandle && Boolean(opts.kickoffPrompt);
            if (shouldKickoff && opts.kickoffPrompt) {
              const resumePrompt = isResuming
                ? `[SESSION RECONNECTED]: Continue teaching smoothly from where we paused on the current chalkboard without repeating already-written notes.`
                : opts.kickoffPrompt;
              client.sendKickoff(resumePrompt);
            }
            setConnectionState((current) =>
              current === "CONNECTED" ? (isMutedRef.current ? "MUTED" : "LISTENING") : current
            );
          },
          onSessionResumptionUpdate: (handle, resumable) => {
            resumptionHandleRef.current = resumable && handle ? handle : null;
          },
          onGoAway: () => {
            triggerTransparentReconnect("goAway");
          },
          onAudioData: (pcm16, sampleRate) => {
            if (targetGeneration !== sessionGenerationRef.current || geminiClientRef.current !== client) return;
            if (suppressStaleTurnAudioRef.current) return;
            if (audioPlayerRef.current) {
              audioPlayerRef.current.playChunk(pcm16, sampleRate);
            }
            opts.onAudioOutputChunk?.(pcm16, sampleRate);
          },
          onVideoData: (data, mimeType) => {
            setLatestVideoFrame(data);
            if (mimeType) {
              setVideoMimeType(mimeType);
            }
          },
          onUserSpeechStart: () => {
            console.log("[useGeminiLive] onUserSpeechStart: Server detected voice activity");
            const wasTeacherActive = Boolean(audioPlayerRef.current?.getIsPlaying() || client.isGenerating());
            if (wasTeacherActive) {
              if (client.isGenerating()) {
                beginTurnAudioSuppression();
              }
              audioPlayerRef.current?.stopAndClear();
              opts.onSpeechInterrupted?.();
              audioStreamerRef.current?.setTeacherSpeaking(false);
            }
            setConnectionState(isMutedRef.current ? "MUTED" : "LISTENING");
          },
          onInterrupted: () => {
            console.log("[useGeminiLive] onInterrupted: Server confirmed barge-in");
            clearTurnAudioSuppression();
            if (audioPlayerRef.current) {
              audioPlayerRef.current.stopAndClear();
            }
            opts.onSpeechInterrupted?.();
            audioStreamerRef.current?.setTeacherSpeaking(false);
            setConnectionState((prev) => (prev !== "MUTED" ? "LISTENING" : "MUTED"));
          },
          onTurnComplete: () => {
            console.log("[useGeminiLive] onTurnComplete: Model finished generation");
            clearTurnAudioSuppression();
            if (audioPlayerRef.current) {
              audioPlayerRef.current.onTurnComplete();
            }
          },
          onThinkingUnsupported: () => {
            thinkingDisabledRef.current = true;
          },
          onTranscript: (text, sender) => {
            if (sender === "user") {
              pedagogicalStateManager.current.handleUserCommand(text);
              opts.onUserTranscript?.(text);
            }
            addTranscript(text, sender);
          },
          onChalkboardToolCall: (action, content, color) => {
            return opts.onChalkboardToolCall?.(action, content, color);
          },
          onVisualAction: (action, params) => {
            opts.onVisualAction?.(action, params);
          },
          onHighlightText: (text, target, color) => {
            if (target === "subtitles" || target === "both" || !target) {
              setActiveHighlight({ text, color, timestamp: Date.now() });
              if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
              highlightTimeoutRef.current = setTimeout(() => {
                setActiveHighlight(null);
              }, 4500);
            }
            opts.onHighlightText?.(text, target, color);
          },
          onGetBoardContent: () => {
            return opts.onGetBoardContent?.() || "";
          },
          onError: (err) => {
            if (targetGeneration !== sessionGenerationRef.current || geminiClientRef.current !== client) return;
            console.error("[useGeminiLive] Connection error:", err);
            if (!isManualEndRef.current && !client.isPaused() && transparentReconnectAttemptsRef.current < 5 && audioStreamerRef.current) {
              triggerTransparentReconnect("error");
              return;
            }
            setErrorMessage("Connection to Gemini Live was interrupted. Click Resume or check your network to continue.");
            setConnectionState("ERROR");
          },
          onClose: (event) => {
            if (targetGeneration !== sessionGenerationRef.current || geminiClientRef.current !== client) return;
            console.log("[useGeminiLive] onClose callback triggered, event:", event);
            if (!isManualEndRef.current && !client.isPaused() && audioStreamerRef.current && transparentReconnectAttemptsRef.current < 5) {
              triggerTransparentReconnect(`close_${event?.code || "unknown"}`);
              return;
            }
            setConnectionState((prev) => (prev === "ERROR" ? "ERROR" : client.isPaused() ? prev : "DISCONNECTED"));
            if (!client.isPaused()) {
              endCallRef.current();
            }
          },
        },
        {
          model: config.model,
          voiceName: activeVoice,
          systemInstruction: opts.systemInstructionOverride,
          enableFunctionCalling: true,
          avatarConfig: opts.avatarConfig,
          pedagogicalStateManager: pedagogicalStateManager.current,
          preferredLanguage: opts.languageOptions?.preferredLanguage || config.preferredLanguage,
          supportedLanguages: opts.languageOptions?.supportedLanguages || config.supportedLanguages || ["en-IN", "hi-IN"],
          languageCode: opts.languageOptions?.languageCode || config.languageCode || "en-IN",
          thinkingLevel: thinkingDisabledRef.current ? "NONE" : (config.thinkingLevel || "MINIMAL"),
          resumptionHandle: resumptionHandleRef.current,
          initialImage: isResuming ? null : opts.initialImage ?? null,
          enforceTeachBeforeQuestion: Boolean(opts.enforceTeachBeforeQuestion),
          initialConceptFoundationReady: Boolean(opts.initialConceptFoundationReady),
        }
      );

      const isStaleGeneration = () => targetGeneration !== sessionGenerationRef.current || geminiClientRef.current !== client;
      if (targetGeneration !== sessionGenerationRef.current) {
        return;
      }
      geminiClientRef.current = client;
      client.setStudentMicMuted(isMutedRef.current);
      client.setRecentTranscriptHistory(transcriptsRef.current.slice(-6));
      await client.connect(isResuming ? undefined : opts.kickoffPrompt);
      if (isStaleGeneration()) {
        try { client.disconnect(); } catch {}
      }
    },
    [addTranscript, beginTurnAudioSuppression, clearTurnAudioSuppression, fetchSessionConfig, selectedVoice]
  );

  // Start Live Tutoring Session
  const startClass = useCallback(async (
    voiceOverride?: GeminiVoice,
    systemInstructionOverride?: string,
    kickoffPrompt?: string,
    onChalkboardToolCall?: (action: string, content: any, color?: string) => any,
    onVisualAction?: (action: string, params: Record<string, any>) => void,
    avatarConfig?: LiveAvatarConfig,
    onAudioOutputChunk?: (pcm16: Int16Array, sampleRate: number) => void,
    onSpeechInterrupted?: () => void,
    languageOptions?: {
      preferredLanguage?: string;
      supportedLanguages?: string[];
      languageCode?: string;
    },
    onGetBoardContent?: () => string,
    onHighlightText?: (text: string, target?: string, color?: string) => void,
    onUserTranscript?: (text: string) => void,
    initialImage?: { base64Data: string; mimeType: string; caption?: string } | null,
    startOptions?: {
      isReconnect?: boolean;
      resetResumption?: boolean;
      enforceTeachBeforeQuestion?: boolean;
      initialConceptFoundationReady?: boolean;
    }
  ) => {
    const generation = ++sessionGenerationRef.current;
    const isReconnectStart = Boolean(startOptions?.isReconnect);
    if (!isReconnectStart) {
      thinkingDisabledRef.current = false;
    }
    clearTurnAudioSuppression();
    if (!isReconnectStart || startOptions?.resetResumption) {
      resumptionHandleRef.current = null;
    }
    // Close any prior WebSocket / audio stream synchronously so two live sessions can NEVER overlap
    if (transparentReconnectTimerRef.current) {
      clearTimeout(transparentReconnectTimerRef.current);
      transparentReconnectTimerRef.current = null;
    }
    if (geminiClientRef.current) {
      try {
        geminiClientRef.current.disconnect({ preserveResumption: isReconnectStart && !startOptions?.resetResumption });
      } catch {}
      geminiClientRef.current = null;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.stopAndClear();
    }

    setErrorMessage(null);
    setConnectionState("CONNECTING");
    isManualEndRef.current = false;
    transparentReconnectAttemptsRef.current = 0;
    isTransparentReconnectingRef.current = false;

    const opts = {
      voiceOverride,
      systemInstructionOverride,
      kickoffPrompt,
      onChalkboardToolCall,
      onVisualAction,
      avatarConfig,
      onAudioOutputChunk,
      onSpeechInterrupted,
      languageOptions,
      onGetBoardContent,
      onHighlightText,
      onUserTranscript,
      initialImage: initialImage ?? null,
      enforceTeachBeforeQuestion: Boolean(startOptions?.enforceTeachBeforeQuestion),
      initialConceptFoundationReady: Boolean(startOptions?.initialConceptFoundationReady),
    };
    activeSessionOptionsRef.current = opts;

    try {
      // 1. Fetch live session config from backend
      const config = await fetchSessionConfig(true, isReconnectStart);
      if (generation !== sessionGenerationRef.current || isManualEndRef.current) {
        return;
      }

      // 2. Initialize AudioPlayer with Web Audio API (reuse if already alive)
      let player = audioPlayerRef.current;
      let audioCtx = sharedAudioCtxRef.current;
      if (!player || !audioCtx || audioCtx.state === "closed") {
        player = new AudioPlayer((isPlaying) => {
          audioStreamerRef.current?.setTeacherSpeaking(isPlaying);
          setConnectionState((prev) => {
            if (prev === "DISCONNECTED" || prev === "ERROR" || prev === "IDLE") return prev;
            if (isPlaying) {
              return "TEACHER_SPEAKING";
            } else {
              return isMutedRef.current ? "MUTED" : "LISTENING";
            }
          });
        });

        audioCtx = await player.init(undefined, 24000);
        if (typeof window !== "undefined") {
          const savedSpeed = localStorage.getItem("anaxly_tutor_speed");
          if (savedSpeed) {
            const parsed = parseFloat(savedSpeed);
            if (!isNaN(parsed) && parsed >= 0.75 && parsed <= 1.3) {
              player.setPlaybackSpeed(parsed);
            }
          }
        }
        audioPlayerRef.current = player;
        sharedAudioCtxRef.current = audioCtx;
      }

      // 3. Initialize AudioStreamer using the SAME AudioContext for hardware echo cancellation
      if (!audioStreamerRef.current) {
        const streamer = new AudioStreamer(
          (base64Chunk) => {
            if (geminiClientRef.current) {
              geminiClientRef.current.sendAudioChunk(base64Chunk);
            }
          },
          () => {
            console.log("[useGeminiLive] Client barge-in detected: stopping teacher playback immediately");
            if (geminiClientRef.current?.isGenerating()) {
              beginTurnAudioSuppression();
            }
            if (audioPlayerRef.current) {
              audioPlayerRef.current.stopAndClear();
            }
            activeSessionOptionsRef.current?.onSpeechInterrupted?.();
            setConnectionState((prev) => (prev !== "MUTED" ? "LISTENING" : "MUTED"));
          },
          () => {
            console.log("[useGeminiLive] Student started speaking");
            // Non-destructive: suppress LISTENING clobber while TEACHER_SPEAKING; deliberate barge-in is handled above.
            setConnectionState((prev) =>
              prev !== "MUTED" && prev !== "TEACHER_SPEAKING" ? "LISTENING" : prev
            );
          },
          () => {
            // Server VAD continuously monitors incoming audio stream and detects turn completion.
          }
        );
      await streamer.start(audioCtx);
      if (generation !== sessionGenerationRef.current || isManualEndRef.current) {
        try { streamer.stop(); } catch {}
        return;
      }
      audioStreamerRef.current = streamer;
      }

      await connectClientInstance(config, opts, isReconnectStart, generation);
      if (generation !== sessionGenerationRef.current || isManualEndRef.current) {
        return;
      }

      // 5. Start Volume Visualizer loop
      startVolumeLoop();
    } catch (err: unknown) {
      const error = err as Error;
      console.error("[useGeminiLive] Start error:", error);
      setErrorMessage(error.message || "Failed to start live class.");
      setConnectionState("ERROR");
      endCall();
    }
  }, [connectClientInstance, fetchSessionConfig, startVolumeLoop]);

  const toggleMute = useCallback(() => {
    if (!audioStreamerRef.current) return;
    const nextMuted = !isMuted;
    audioStreamerRef.current.setMuted(nextMuted);
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    geminiClientRef.current?.setStudentMicMuted(nextMuted);
    
    // Flush only if the student was mid-speech when clicking mute; never send synthetic turn endings when already silent
    if (nextMuted && geminiClientRef.current && userVolumeRef.current > 0.015) {
      geminiClientRef.current.sendAudioStreamEnd();
    }

    setConnectionState((prev) => {
      if (prev === "TEACHER_SPEAKING") return prev;
      return nextMuted ? "MUTED" : "LISTENING";
    });
  }, [isMuted]);

  // End Live Call
  const endCall = useCallback(() => {
    sessionGenerationRef.current += 1;
    isManualEndRef.current = true;
    clearTurnAudioSuppression();
    isTransparentReconnectingRef.current = false;
    transparentReconnectAttemptsRef.current = 0;
    if (transparentReconnectTimerRef.current) {
      clearTimeout(transparentReconnectTimerRef.current);
      transparentReconnectTimerRef.current = null;
    }
    resumptionHandleRef.current = null;
    lockedVoiceRef.current = null;
    tokenCacheRef.current = null;
    activeSessionOptionsRef.current = null;

    stopVolumeLoop();

    if (audioStreamerRef.current) {
      audioStreamerRef.current.stop();
      audioStreamerRef.current = null;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.stopAndClear();
      audioPlayerRef.current.close().catch(() => {});
      audioPlayerRef.current = null;
    }

    if (sharedAudioCtxRef.current && sharedAudioCtxRef.current.state !== "closed") {
      try {
        sharedAudioCtxRef.current.close().catch(() => {});
      } catch {
        // Ignore close error
      }
      sharedAudioCtxRef.current = null;
    }

    if (geminiClientRef.current) {
      geminiClientRef.current.disconnect();
      geminiClientRef.current = null;
    }

    setLatestVideoFrame(null);
    setIsMuted(false);
    setActiveHighlight(null);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    setConnectionState((prev) => (prev === "ERROR" ? "ERROR" : "DISCONNECTED"));
  }, [stopVolumeLoop]);

  useEffect(() => {
    endCallRef.current = endCall;
  }, [endCall]);

  // Reset to Idle
  const resetToIdle = useCallback(() => {
    endCall();
    setErrorMessage(null);
    setConnectionState("IDLE");
    setTranscripts([]);
    setLatestVideoFrame(null);
  }, [endCall]);

  const setTeacherAudioMuted = useCallback((muted: boolean) => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.setOutputMuted(muted);
    }
  }, []);

  const pauseClass = useCallback(() => {
    if (transparentReconnectTimerRef.current) {
      clearTimeout(transparentReconnectTimerRef.current);
      transparentReconnectTimerRef.current = null;
    }
    isTransparentReconnectingRef.current = false;
    geminiClientRef.current?.setPaused(true);
    audioPlayerRef.current?.stopAndClear();
    void audioPlayerRef.current?.pause();
    audioStreamerRef.current?.setTeacherSpeaking(false);
    setConnectionState(isMutedRef.current ? "MUTED" : "LISTENING");
  }, []);

  const resumeClass = useCallback(async (resumePrompt?: string): Promise<boolean> => {
    setErrorMessage(null);
    const client = geminiClientRef.current;
    if (client && client.isSocketOpen() && audioStreamerRef.current) {
      try {
        if (sharedAudioCtxRef.current && sharedAudioCtxRef.current.state === "suspended") {
          await sharedAudioCtxRef.current.resume();
        }
        await audioPlayerRef.current?.resume();
        client.setPaused(false);
        setConnectionState(isMutedRef.current ? "MUTED" : "LISTENING");
        if (resumePrompt?.trim()) {
          client.sendTextMessage(resumePrompt.trim());
        }
        return true;
      } catch (err) {
        console.warn("[useGeminiLive] In-place resume failed, falling back to reconnect:", err);
      }
    }
    return false;
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const setPlaybackSpeed = useCallback((speed: number) => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.setPlaybackSpeed(speed);
    }
  }, []);

  const sendBoardContext = useCallback((summary: string) => {
    if (geminiClientRef.current) {
      geminiClientRef.current.sendBoardContext(summary);
    }
  }, []);

  const sendTextMessage = useCallback((text: string, displayText?: string) => {
    if (geminiClientRef.current && text?.trim()) {
      if (audioPlayerRef.current?.getIsPlaying() || geminiClientRef.current.isGenerating()) {
        beginTurnAudioSuppression();
      }
      if (audioPlayerRef.current) {
        audioPlayerRef.current.stopAndClear();
      }
      geminiClientRef.current.sendTextMessage(text.trim());
      const visibleText = displayText !== undefined ? displayText.trim() : (text.trim().startsWith('[') ? '' : text.trim());
      if (visibleText) {
        addTranscript(visibleText, "user");
      }
    }
  }, [addTranscript, beginTurnAudioSuppression]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  return {
    connectionState,
    isMuted,
    errorMessage,
    transcripts,
    teacherVolume: 0,
    userVolume: 0,
    teacherVolumeRef,
    userVolumeRef,
    getTeacherVolume: () => teacherVolumeRef.current,
    getUserVolume: () => userVolumeRef.current,
    audioPlayerRef,
    audioStreamerRef,
    selectedVoice,
    setSelectedVoice,
    latestVideoFrame,
    videoMimeType,
    studentProfile,
    activeHighlight,
    setActiveHighlight,
    startClass,
    toggleMute,
    setTeacherAudioMuted,
    pauseClass,
    resumeClass,
    clearError,
    setPlaybackSpeed,
    endCall,
    resetToIdle,
    sendBoardContext,
    sendTextMessage,
    setAwaitingStudentAnswer: (awaiting: boolean) => geminiClientRef.current?.setAwaitingStudentAnswer(awaiting),
    resetConceptTeachingProgress: (opts?: { visualRendered?: boolean; workedExampleDone?: boolean; ruleWritten?: boolean }) =>
      geminiClientRef.current?.resetConceptTeachingProgress(opts),
    markConceptVisualRendered: (kind?: string) => geminiClientRef.current?.markConceptVisualRendered(kind),
    pedagogicalStateManager: pedagogicalStateManager.current,
  };
}
