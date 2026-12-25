import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Square, Volume2, VolumeX } from 'lucide-react';
import { apiUrl, buildAuthenticatedWsUrl, getCloudflareAccessToken } from '../lib/cloudflareAuth';

export function cleanTextForSpeech(text: string): string {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[\s*(?:GAME|MEMORY|TRANSCRIPT):[\s\S]*?\]\]/gi, '')
    .replace(/G\s+CHAUTARI/gi, 'जी चौतारी')
    .replace(/(^|\s)G(\s|$|[,.!?।])/g, '$1जी$2')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[•*#_~]/g, ' ')
    .replace(/[—·]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toPlayableAudioSrc(base64Data: string, rawMimeType?: string): string {
  const rawMime = typeof rawMimeType === 'string' && rawMimeType ? rawMimeType : 'audio/wav';
  if (!/^audio\/(l16|pcm)/i.test(rawMime)) {
    return `data:${rawMime};base64,${base64Data}`;
  }
  const rateMatch = rawMime.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]))) : 24000;
  const bin = atob(base64Data);
  const pcmLen = bin.length;
  const wav = new ArrayBuffer(44 + pcmLen);
  const view = new DataView(wav);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);
  const bytes = new Uint8Array(wav, 44);
  for (let i = 0; i < pcmLen; i++) bytes[i] = bin.charCodeAt(i);
  let outBin = '';
  const full = new Uint8Array(wav);
  for (let i = 0; i < full.length; i += 0x8000) {
    outBin += String.fromCharCode(...full.subarray(i, i + 0x8000));
  }
  return `data:audio/wav;base64,${btoa(outBin)}`;
}

const ttsAudioCache = new Map<string, string>();
let activeTtsAudio: HTMLAudioElement | null = null;
let activeTtsAbort: AbortController | null = null;
let ttsSessionSeq = 0;

export function stopGSpeech(): void {
  ttsSessionSeq += 1;
  try {
    activeTtsAbort?.abort();
  } catch {}
  activeTtsAbort = null;
  try {
    if (activeTtsAudio) {
      activeTtsAudio.pause();
      activeTtsAudio.src = '';
      activeTtsAudio = null;
    }
  } catch {}
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

function playBrowserFallbackSpeech(text: string, seq: number, onEnd?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || seq !== ttsSessionSeq) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const hasDevanagari = /[\u0900-\u097F]/.test(text);
    const voices = window.speechSynthesis.getVoices() || [];
    let pickedVoice: SpeechSynthesisVoice | undefined;
    if (hasDevanagari) {
      pickedVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('ne')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi-in')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
      utterance.lang = pickedVoice?.lang || 'ne-NP';
    } else {
      pickedVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      utterance.lang = pickedVoice?.lang || 'en-US';
    }
    if (pickedVoice) utterance.voice = pickedVoice;
    utterance.rate = 1.08;
    utterance.pitch = 1.02;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onEnd?.();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function speakGText(rawText: string, onEnd?: () => void, mode?: string): boolean {
  const text = cleanTextForSpeech(rawText);
  if (!text) {
    onEnd?.();
    return false;
  }
  stopGSpeech();
  const seq = ttsSessionSeq;
  const cacheKey = text.slice(0, 900);
  const cachedSrc = ttsAudioCache.get(cacheKey);
  if (cachedSrc) {
    try {
      const audio = new Audio(cachedSrc);
      audio.playbackRate = 1.04;
      activeTtsAudio = audio;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (activeTtsAudio === audio) activeTtsAudio = null;
        onEnd?.();
      };
      audio.onended = finish;
      audio.onerror = finish;
      void audio.play().catch(finish);
      return true;
    } catch {}
  }

  const controller = new AbortController();
  activeTtsAbort = controller;

  void (async () => {
    try {
      let childToken = '';
      try { childToken = sessionStorage.getItem('gchautari.childSession') || ''; } catch {}
      const res = await fetch(apiUrl('/api/g/tts'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}),
          ...(childToken ? { 'x-child-session': childToken } : {}),
        },
        body: JSON.stringify({ text: cacheKey, ...(mode ? { mode } : {}) }),
        signal: controller.signal,
      });
      if (seq !== ttsSessionSeq) return;
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data?.audioBase64 === 'string' && data.audioBase64) {
        const src = toPlayableAudioSrc(data.audioBase64, data.mimeType);
        if (ttsAudioCache.size >= 30) {
          const oldest = ttsAudioCache.keys().next().value;
          if (oldest) ttsAudioCache.delete(oldest);
        }
        ttsAudioCache.set(cacheKey, src);
        const audio = new Audio(src);
        audio.playbackRate = 1.04;
        activeTtsAudio = audio;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          if (activeTtsAudio === audio) activeTtsAudio = null;
          onEnd?.();
        };
        audio.onended = finish;
        audio.onerror = finish;
        await audio.play();
        return;
      }
      if (res.status === 403 || res.status === 429) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('khelghar:g-voice-error', {
              detail: {
                message:
                  typeof data?.error === 'string' && data.error.trim()
                    ? data.error.trim()
                    : 'AI Voice अहिले उपलब्ध छैन।',
              },
            })
          );
        }
        onEnd?.();
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== ttsSessionSeq) {
        onEnd?.();
        return;
      }
    }
    if (seq === ttsSessionSeq) {
      playBrowserFallbackSpeech(text, seq, onEnd);
    } else {
      onEnd?.();
    }
  })();

  return true;
}

function downsampleTo16k(input: Float32Array, fromRate: number): Int16Array {
  if (fromRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = fromRate / 16000;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const avg = count > 0 ? sum / count : input[start] || 0;
    const s = Math.max(-1, Math.min(1, avg));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(byteLen / 2);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function formatCallDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface GVoiceChatBarProps {
  active: boolean;
  mode: 'child' | 'adult';
  onClose: () => void;
}

export const GVoiceChatBar: React.FC<GVoiceChatBarProps> = ({ active, mode, onClose }) => {
  const [phase, setPhase] = useState<'connecting' | 'live' | 'fallback'>('connecting');
  const [gSpeaking, setGSpeaking] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [micActiveLevel, setMicActiveLevel] = useState(0);
  const [callSeconds, setCallSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState('');

  // Fallback ephemeral push-to-talk states (used only if live WS is unavailable)
  const [fallbackRecording, setFallbackRecording] = useState(false);
  const [fallbackBusy, setFallbackBusy] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const closedRef = useRef(false);
  const livePipelineCancelledRef = useRef(false);
  const liveReadyRef = useRef(false);
  const liveConnectTimerRef = useRef<number | null>(null);
  const lastMicLevelPushRef = useRef(0);

  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<BlobPart[]>([]);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (outputGainRef.current) {
      outputGainRef.current.gain.value = speakerMuted ? 0 : 1;
    }
    if (speakerMuted && fallbackAudioRef.current) {
      fallbackAudioRef.current.pause();
      fallbackAudioRef.current = null;
      setGSpeaking(false);
    }
  }, [speakerMuted]);

  const stopQueuedOutput = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {}
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    try {
      if (fallbackAudioRef.current) {
        fallbackAudioRef.current.pause();
        fallbackAudioRef.current = null;
      }
    } catch {}
    setGSpeaking(false);
  }, []);

  const stopLivePipelines = useCallback(() => {
    livePipelineCancelledRef.current = true;
    liveReadyRef.current = false;
    if (liveConnectTimerRef.current !== null) {
      window.clearTimeout(liveConnectTimerRef.current);
      liveConnectTimerRef.current = null;
    }
    setMicActiveLevel(0);
    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;
    try {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    micStreamRef.current = null;
    try {
      void inputCtxRef.current?.close();
    } catch {}
    inputCtxRef.current = null;
    try {
      void outputCtxRef.current?.close();
    } catch {}
    outputCtxRef.current = null;
    outputGainRef.current = null;
    try {
      wsRef.current?.close();
    } catch {}
    wsRef.current = null;
  }, []);

  const cleanupAll = useCallback(() => {
    closedRef.current = true;
    stopQueuedOutput();
    stopGSpeech();
    try {
      if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') {
        fallbackRecorderRef.current.stop();
      }
    } catch {}
    fallbackRecorderRef.current = null;
    stopLivePipelines();
  }, [stopQueuedOutput, stopLivePipelines]);

  useEffect(() => {
    if (!active) {
      cleanupAll();
      return;
    }
    closedRef.current = false;
    livePipelineCancelledRef.current = false;
    liveReadyRef.current = false;
    setPhase('connecting');
    setVoiceError('');
    setCallSeconds(0);
    setMicMuted(false);
    setSpeakerMuted(false);
    setGSpeaking(false);
    setMicActiveLevel(0);

    let wsOpenedReady = false;
    let enteredFallback = false;

    const enterFallback = (reason?: string) => {
      if (closedRef.current || enteredFallback) return;
      enteredFallback = true;
      stopQueuedOutput();
      stopLivePipelines();
      setPhase('fallback');
      setVoiceError(reason ? reason : '');
    };

    const schedulePcmPlayback = (base64Pcm: string) => {
      const outCtx = outputCtxRef.current;
      const gain = outputGainRef.current;
      if (!outCtx || !gain || closedRef.current || livePipelineCancelledRef.current) return;
      if (outCtx.state === 'suspended') {
        void outCtx.resume().catch(() => {});
      }
      const floatSamples = base64PcmToFloat32(base64Pcm);
      if (!floatSamples.length) return;
      const buffer = outCtx.createBuffer(1, floatSamples.length, 24000);
      buffer.getChannelData(0).set(floatSamples);
      const src = outCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(gain);

      const startAt = Math.max(outCtx.currentTime, nextStartTimeRef.current);
      nextStartTimeRef.current = startAt + buffer.duration;
      activeSourcesRef.current.add(src);
      setGSpeaking(true);

      src.onended = () => {
        activeSourcesRef.current.delete(src);
        if (activeSourcesRef.current.size === 0) {
          setGSpeaking(false);
        }
      };
      src.start(startAt);
    };

    liveConnectTimerRef.current = window.setTimeout(() => {
      if (!closedRef.current && !enteredFallback && !wsOpenedReady) {
        enterFallback('Live आवाज जोडिन समय लाग्यो — माइक थिचेर बोल्नुहोस्।');
      }
    }, 17000);

    let liveChildToken = '';
    try { liveChildToken = sessionStorage.getItem('gchautari.childSession') || ''; } catch {}
    const livePath = `/ws/g/live?mode=${encodeURIComponent(mode)}${liveChildToken ? `&childSession=${encodeURIComponent(liveChildToken)}` : ''}`;
    void buildAuthenticatedWsUrl(livePath).then((wsUrl) => {
      if (closedRef.current || livePipelineCancelledRef.current || enteredFallback) return;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (closedRef.current || enteredFallback) return;
        try {
          const msg = JSON.parse(String(event.data || '{}'));
          if (msg.type === 'ready') {
            wsOpenedReady = true;
            liveReadyRef.current = true;
            if (liveConnectTimerRef.current !== null) {
              window.clearTimeout(liveConnectTimerRef.current);
              liveConnectTimerRef.current = null;
            }
            setPhase('live');
            setVoiceError('');
          } else if (msg.type === 'audio' && typeof msg.data === 'string') {
            schedulePcmPlayback(msg.data);
          } else if (msg.type === 'interrupted') {
            stopQueuedOutput();
          } else if (msg.type === 'fallback') {
            enterFallback(msg.error ? String(msg.error) : 'Live आवाज उपलब्ध छैन — माइक थिचेर बोल्नुहोस्।');
          }
        } catch {}
      };

      ws.onerror = () => {
        if (!closedRef.current && !enteredFallback) {
          enterFallback(
            wsOpenedReady
              ? 'Live आवाज जडान टुट्यो — माइक थिचेर बोल्न सक्नुहुन्छ।'
              : 'Live आवाज जोडिन सकेन — माइक थिचेर बोल्नुहोस्।'
          );
        }
      };

      ws.onclose = () => {
        if (!closedRef.current && !enteredFallback) {
          enterFallback(
            wsOpenedReady
              ? 'Live आवाज जडान बन्द भयो — माइक थिचेर फेरि बोल्न सक्नुहुन्छ।'
              : 'Live आवाज उपलब्ध भएन — माइक थिचेर बोल्नुहोस्।'
          );
        }
      };
    }).catch(() => {
      if (!closedRef.current && !enteredFallback) {
        enterFallback('Live आवाज जडान सुरु हुन सकेन — माइक थिचेर बोल्नुहोस्।');
      }
    });

    const createCompatibleAudioContext = (preferredSampleRate: number): AudioContext => {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      try {
        return new AudioCtx({ sampleRate: preferredSampleRate });
      } catch {
        return new AudioCtx();
      }
    };

    const startAudioPipelines = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('यो ब्राउजरमा माइक्रोफोन उपलब्ध छैन।');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        if (closedRef.current || livePipelineCancelledRef.current || enteredFallback) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = stream;

        const inputCtx = createCompatibleAudioContext(16000);
        const outputCtx = createCompatibleAudioContext(24000);
        await inputCtx.resume().catch(() => {});
        await outputCtx.resume().catch(() => {});
        if (closedRef.current || livePipelineCancelledRef.current || enteredFallback) {
          stream.getTracks().forEach((t) => t.stop());
          void inputCtx.close().catch(() => {});
          void outputCtx.close().catch(() => {});
          return;
        }
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;

        const gainNode = outputCtx.createGain();
        gainNode.gain.value = speakerMutedRef.current ? 0 : 1;
        gainNode.connect(outputCtx.destination);
        outputGainRef.current = gainNode;

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(2048, 1, 1);
        const silentSink = inputCtx.createGain();
        silentSink.gain.value = 0;

        source.connect(processor);
        processor.connect(silentSink);
        silentSink.connect(inputCtx.destination);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (inputCtx.state === 'suspended') {
            void inputCtx.resume().catch(() => {});
          }
          const channel = event.inputBuffer.getChannelData(0);
          if (closedRef.current || livePipelineCancelledRef.current || micMutedRef.current) {
            setMicActiveLevel(0);
            return;
          }
          // Measure the physical microphone independently of Gemini/WebSocket readiness.
          const nowMs = Date.now();
          if (nowMs - lastMicLevelPushRef.current >= 150) {
            lastMicLevelPushRef.current = nowMs;
            let sumSq = 0;
            for (let i = 0; i < channel.length; i += 8) {
              sumSq += channel[i] * channel[i];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, Math.ceil(channel.length / 8)));
            setMicActiveLevel(Math.min(1, rms * 6));
          }
          if (!liveReadyRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

          const pcm16 = downsampleTo16k(channel, inputCtx.sampleRate);
          const b64 = int16ToBase64(pcm16);
          try {
            wsRef.current.send(JSON.stringify({ type: 'audio', data: b64 }));
          } catch {}
        };
      } catch (err) {
        if (!closedRef.current && !enteredFallback) {
          setVoiceError(err instanceof Error ? err.message : 'माइक्रोफोन अनुमति दिनुहोस्।');
        }
      }
    };

    void startAudioPipelines();

    return () => {
      cleanupAll();
    };
  }, [active, mode, cleanupAll, stopLivePipelines, stopQueuedOutput]);

  useEffect(() => {
    if (!active || phase !== 'live') return;
    const timer = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, phase]);

  const sendEphemeralAudio = useCallback(
    async (blob: Blob) => {
      if (!blob.size || closedRef.current) return;
      setFallbackBusy(true);
      setVoiceError('');
      try {
        const audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('आवाज पढ्न सकिएन।'));
          reader.readAsDataURL(blob);
        });
        const childToken = sessionStorage.getItem('gchautari.childSession') || '';
        const response = await fetch(apiUrl('/api/g/voice'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}),
            ...(childToken ? { 'x-child-session': childToken } : {}),
          },
          body: JSON.stringify({
            audioBase64,
            mimeType: blob.type || 'audio/webm',
            mode,
            ephemeral: true,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'आवाज पठाउन सकिएन।');
        if (speakerMutedRef.current || closedRef.current) return;

        const replyText = typeof data.reply === 'string' ? data.reply.trim() : '';
        if (typeof data.replyAudioBase64 === 'string' && data.replyAudioBase64) {
          const playSrc = toPlayableAudioSrc(data.replyAudioBase64, data.replyAudioMimeType);
          const audio = new Audio(playSrc);
          audio.playbackRate = 1.04;
          fallbackAudioRef.current = audio;
          setGSpeaking(true);
          await new Promise<void>((resolve) => {
            let finished = false;
            const finish = () => {
              if (finished) return;
              finished = true;
              if (fallbackAudioRef.current === audio) fallbackAudioRef.current = null;
              setGSpeaking(false);
              resolve();
            };
            const fallbackToText = () => {
              if (finished) return;
              if (fallbackAudioRef.current === audio) fallbackAudioRef.current = null;
              audio.onended = null;
              audio.onerror = null;
              if (replyText) {
                const started = speakGText(replyText, finish, mode);
                if (!started) finish();
              } else {
                finish();
              }
            };
            audio.onended = finish;
            audio.onerror = fallbackToText;
            void audio.play().catch(fallbackToText);
          });
        } else if (replyText) {
          setGSpeaking(true);
          await new Promise<void>((resolve) => {
            const started = speakGText(replyText, () => {
              setGSpeaking(false);
              resolve();
            }, mode);
            if (!started) {
              setGSpeaking(false);
              resolve();
            }
          });
        } else {
          throw new Error('G बाट आवाजसहितको जवाफ आएन। फेरि प्रयास गर्नुहोस्।');
        }
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'आवाजमा कुरा गर्न सकिएन।');
      } finally {
        setFallbackBusy(false);
      }
    },
    [mode]
  );

  const toggleFallbackRecord = useCallback(async () => {
    if (gSpeaking) {
      stopQueuedOutput();
      stopGSpeech();
      return;
    }
    if (fallbackBusy) return;
    if (fallbackRecording && fallbackRecorderRef.current) {
      try {
        fallbackRecorderRef.current.stop();
      } catch {}
      return;
    }
    // Ensure live pipeline is completely stopped so Android grants exclusive mic access to MediaRecorder
    stopLivePipelines();
    setVoiceError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mimeType =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) =>
              MediaRecorder.isTypeSupported(t)
            )
          : undefined;
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      fallbackChunksRef.current = [];
      fallbackRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) fallbackChunksRef.current.push(e.data);
      };
      recorder.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        fallbackRecorderRef.current = null;
        setFallbackRecording(false);
        setVoiceError('आवाज रेकर्ड गर्न सकिएन। फेरि प्रयास गर्नुहोस्।');
      };
      recorder.onstop = () => {
        const blob = new Blob(fallbackChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        fallbackRecorderRef.current = null;
        setFallbackRecording(false);
        if (blob.size > 0) {
          void sendEphemeralAudio(blob);
        } else {
          setVoiceError('आवाज रेकर्ड भएन — अलिकति बेर थिचेर स्पष्ट बोल्नुहोस्।');
        }
      };
      recorder.start(250);
      setFallbackRecording(true);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'माइक्रोफोन अनुमति दिनुहोस्।');
    }
  }, [gSpeaking, fallbackBusy, fallbackRecording, sendEphemeralAudio, stopLivePipelines, stopQueuedOutput]);

  if (!active) return null;

  const statusLabel =
    phase === 'connecting'
      ? 'G सँग Live आवाज जोडिँदैछ…'
      : phase === 'live'
        ? gSpeaking
          ? 'G बोल्दैछ…'
          : micMuted
            ? 'माइक म्युट छ'
            : 'गफ हुँदैछ · सिधै बोल्नुहोस्'
        : gSpeaking
          ? 'G बोल्दैछ…'
          : fallbackBusy
            ? 'G सुन्दै र सोच्दैछ…'
            : fallbackRecording
              ? 'बोल्नुहोस्… पठाउन थिच्नुहोस्'
              : 'बोल्न माइक थिच्नुहोस्';

  const orbScale = gSpeaking
    ? 'scale-110 ring-4 ring-violet-400/50 shadow-[0_0_24px_rgba(167,139,250,0.65)]'
    : (phase === 'live' && micActiveLevel > 0.08 && !micMuted) || (phase === 'fallback' && fallbackRecording)
      ? 'scale-105 ring-4 ring-emerald-400/45 shadow-[0_0_20px_rgba(52,211,153,0.5)]'
      : 'ring-2 ring-white/15';

  return (
    <div className="mb-2 rounded-2xl border border-violet-300/30 bg-gradient-to-r from-[#1E1A3B] via-[#18243A] to-[#132C3B] p-3.5 shadow-xl space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-500 text-base font-black text-white transition-all duration-150 ${orbScale}`}
          >
            G
            {phase === 'live' && (
              <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#18243A] bg-emerald-400" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white truncate">{statusLabel}</span>
              {phase === 'live' && (
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-200">
                  LIVE {formatCallDuration(callSeconds)}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-cyan-100/70 truncate">
              {phase === 'live'
                ? 'दुई जना साथी गफ गरेजस्तै सिधै बोल्नुहोस् — लेखिरहनु पर्दैन'
                : 'प्रत्यक्ष नेपाली आवाज संवाद'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {phase === 'fallback' ? (
            <button
              type="button"
              disabled={fallbackBusy}
              onClick={() => void toggleFallbackRecord()}
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-white transition-colors disabled:opacity-50 ${
                fallbackRecording
                  ? 'bg-rose-600 animate-pulse'
                  : gSpeaking
                    ? 'bg-amber-600'
                    : 'bg-violet-600 hover:bg-violet-500'
              }`}
              aria-label={fallbackRecording ? 'पठाउन थिच्नुहोस्' : 'बोल्नुहोस्'}
              title={fallbackRecording ? 'पठाउनुहोस्' : 'बोल्नुहोस्'}
            >
              {fallbackRecording || gSpeaking ? (
                <Square className="h-4 w-4 fill-current" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                void inputCtxRef.current?.resume().catch(() => {});
                void outputCtxRef.current?.resume().catch(() => {});
                setMicMuted((m) => !m);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                micMuted
                  ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                  : 'border-emerald-300/30 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              }`}
              aria-label={micMuted ? 'माइक खोल्नुहोस्' : 'माइक म्युट गर्नुहोस्'}
              title={micMuted ? 'माइक अन गर्नुहोस्' : 'माइक म्युट'}
            >
              {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSpeakerMuted((s) => !s)}
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
              speakerMuted
                ? 'border-white/10 bg-white/5 text-slate-400'
                : 'border-cyan-300/30 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30'
            }`}
            aria-label={speakerMuted ? 'स्पिकर खोल्नुहोस्' : 'स्पिकर बन्द गर्नुहोस्'}
            title={speakerMuted ? 'स्पिकर बन्द' : 'स्पिकर चालु'}
          >
            {speakerMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              cleanupAll();
              onClose();
            }}
            className="flex h-9 items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-600 px-2.5 text-xs font-bold text-white hover:bg-rose-500"
            aria-label="आवाज कल काट्नुहोस्"
            title="आवाज कल काट्नुहोस्"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>काट्नुहोस्</span>
          </button>
        </div>
      </div>

      {fallbackBusy && (
        <div className="flex items-center gap-2 text-[11px] text-cyan-100/90" role="status" aria-live="polite">
          <span className="h-2 w-2 rounded-full bg-cyan-300 animate-pulse" />
          आवाज बुझ्दै र जवाफ तयार गर्दैछ…
        </div>
      )}
      {voiceError && <p className="text-[11px] text-rose-300">{voiceError}</p>}
    </div>
  );
};
