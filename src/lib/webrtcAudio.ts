import { useEffect, useRef, useState } from 'react';

export interface OpusTuneOptions {
  maxAverageBitrateBps?: number;
  maxPlaybackRate?: number;
  stereo?: boolean;
  useDtx?: boolean;
  useFec?: boolean;
  maxBandwidthKbps?: number;
}

export const VOICE_CALL_BITRATE_BPS = 24_000;
export const GROUP_VOICE_BITRATE_BPS = 20_000;
export const MUSIC_CALL_BITRATE_BPS = 40_000;

/**
 * Optimizes SDP for low-bandwidth, packet-loss-resilient Opus voice calling:
 * - useinbandfec=1 (recovers lost packets on weak mobile networks)
 * - usedtx=1 (stops transmitting audio packets during silence)
 * - maxaveragebitrate=20000..24000 (cuts cellular data use by >50% vs default)
 * - stereo=0 / sprop-stereo=0 (mono voice clarity)
 */
export function tuneOpusSdp(sdp: string, options: OpusTuneOptions = {}): string {
  if (!sdp || typeof sdp !== 'string') return sdp;
  const maxAverageBitrateBps = Math.max(12_000, Math.min(64_000, Math.round(options.maxAverageBitrateBps ?? VOICE_CALL_BITRATE_BPS)));
  const maxPlaybackRate = Math.max(16_000, Math.min(48_000, Math.round(options.maxPlaybackRate ?? 24_000)));
  const stereo = Boolean(options.stereo);
  const useDtx = options.useDtx !== false;
  const useFec = options.useFec !== false;
  const maxBandwidthKbps = Math.max(20, Math.min(96, Math.round(options.maxBandwidthKbps ?? Math.ceil(maxAverageBitrateBps / 1000) + 8)));

  const lineSep = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);

  const opusPayloadTypes = new Set<string>();
  for (const line of lines) {
    const match = line.match(/^a=rtpmap:(\d+)\s+opus\/\d+/i);
    if (match?.[1]) {
      opusPayloadTypes.add(match[1]);
    }
  }
  if (opusPayloadTypes.size === 0) return sdp;

  const mergeFmtpParams = (existingParams: string): string => {
    const map = new Map<string, string>();
    for (const part of existingParams.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) {
        map.set(trimmed, '');
      } else {
        map.set(trimmed.slice(0, eq).trim().toLowerCase(), trimmed.slice(eq + 1).trim());
      }
    }
    map.set('minptime', '10');
    map.set('useinbandfec', useFec ? '1' : '0');
    map.set('usedtx', useDtx ? '1' : '0');
    map.set('maxaveragebitrate', String(maxAverageBitrateBps));
    map.set('maxplaybackrate', String(maxPlaybackRate));
    map.set('sprop-maxcapturerate', String(maxPlaybackRate));
    map.set('stereo', stereo ? '1' : '0');
    map.set('sprop-stereo', stereo ? '1' : '0');

    return Array.from(map.entries())
      .map(([k, v]) => (v === '' ? k : `${k}=${v}`))
      .join(';');
  };

  const handledFmtp = new Set<string>();
  const out: string[] = [];
  let inAudioSection = false;
  let wroteAudioBandwidth = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('m=')) {
      inAudioSection = line.startsWith('m=audio ');
      wroteAudioBandwidth = false;
      out.push(line);
      continue;
    }

    if (inAudioSection && line.startsWith('b=AS:')) {
      out.push(`b=AS:${maxBandwidthKbps}`);
      wroteAudioBandwidth = true;
      continue;
    }

    if (inAudioSection && line.startsWith('c=') && !wroteAudioBandwidth) {
      out.push(line);
      out.push(`b=AS:${maxBandwidthKbps}`);
      wroteAudioBandwidth = true;
      continue;
    }

    const fmtpMatch = line.match(/^a=fmtp:(\d+)\s*(.*)$/i);
    if (fmtpMatch && opusPayloadTypes.has(fmtpMatch[1])) {
      const pt = fmtpMatch[1];
      handledFmtp.add(pt);
      out.push(`a=fmtp:${pt} ${mergeFmtpParams(fmtpMatch[2] || '')}`);
      continue;
    }

    out.push(line);

    const rtpmapMatch = line.match(/^a=rtpmap:(\d+)\s+opus\/\d+/i);
    if (rtpmapMatch && opusPayloadTypes.has(rtpmapMatch[1])) {
      const pt = rtpmapMatch[1];
      const hasLaterFmtp = lines.slice(i + 1).some((l) => l.startsWith(`a=fmtp:${pt} `));
      if (!hasLaterFmtp && !handledFmtp.has(pt)) {
        handledFmtp.add(pt);
        out.push(`a=fmtp:${pt} ${mergeFmtpParams('')}`);
      }
    }
  }

  return out.join(lineSep);
}

/**
 * Applies explicit encoder maxBitrate on all outgoing audio RTCRtpSenders.
 */
export async function applyAudioSenderEncoding(
  pc: RTCPeerConnection | null | undefined,
  maxBitrateBps = VOICE_CALL_BITRATE_BPS
): Promise<void> {
  if (!pc) return;
  const clamped = Math.max(12_000, Math.min(64_000, Math.round(maxBitrateBps)));
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== 'audio') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = clamped;
      try {
        (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).priority = 'high';
        (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).networkPriority = 'high';
      } catch {}
      await sender.setParameters(params).catch(async () => {
        const retryParams = sender.getParameters();
        if (!retryParams.encodings || retryParams.encodings.length === 0) {
          retryParams.encodings = [{}];
        }
        retryParams.encodings[0].maxBitrate = clamped;
        await sender.setParameters(retryParams);
      });
    } catch {}
  }
}

/**
 * Tunes SDP with Opus DTX/FEC/Bitrate before committing local description,
 * falling back cleanly to the untuned SDP if a WebView rejects any parameter.
 */
export async function setLocalDescriptionWithOpusTuning(
  pc: RTCPeerConnection,
  desc?: RTCSessionDescriptionInit | null,
  options?: OpusTuneOptions
): Promise<void> {
  if (!desc) {
    await pc.setLocalDescription();
    if (pc.localDescription?.sdp) {
      try {
        const tuned = tuneOpusSdp(pc.localDescription.sdp, options);
        if (tuned !== pc.localDescription.sdp) {
          await pc.setLocalDescription({ type: pc.localDescription.type, sdp: tuned });
        }
      } catch {}
    }
    return;
  }
  const originalSdp = desc.sdp || '';
  const tunedSdp = originalSdp ? tuneOpusSdp(originalSdp, options) : originalSdp;
  try {
    await pc.setLocalDescription({ type: desc.type, sdp: tunedSdp });
  } catch {
    await pc.setLocalDescription(desc);
  }
}

export interface LocalMicVadController {
  setGateEnabled: (enabled: boolean) => void;
  setForceMuted: (muted: boolean) => void;
  isSpeaking: () => boolean;
  stop: () => void;
}

/**
 * Lightweight bandpass-filtered Voice Activity Detector (VAD) with hangover
 * for group voice rooms:
 * - Monitors a cloned audio track so muting the transmitted track never blinds the detector.
 * - Uses 700ms hangover so spoken words never clip at ends.
 * - Samples at 10Hz to keep mobile battery/CPU overhead negligible.
 */
export function createLocalMicVadController(opts: {
  stream: MediaStream;
  threshold?: number;
  hangoverMs?: number;
  gateEnabled?: boolean;
  onSpeakingChange?: (speaking: boolean, level: number) => void;
}): LocalMicVadController {
  const sendTrack = opts.stream.getAudioTracks()[0] || null;
  const threshold = opts.threshold ?? 0.015;
  const hangoverMs = opts.hangoverMs ?? 750;
  let gateEnabled = opts.gateEnabled !== false;
  let forceMuted = false;
  let speaking = false;
  let lastVoiceAt = 0;
  let stopped = false;

  let monitorTrack: MediaStreamTrack | null = null;
  let monitorStream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const syncTrackEnabled = () => {
    if (!sendTrack) return;
    if (forceMuted) {
      sendTrack.enabled = false;
      return;
    }
    // Only apply hard track gating if we have an independent cloned monitor track;
    // otherwise rely on Opus usedtx=1 + visual speaking detection so audio never gets stuck muted.
    if (gateEnabled && monitorTrack) {
      sendTrack.enabled = speaking;
    } else {
      sendTrack.enabled = true;
    }
  };

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (AudioCtx && sendTrack && typeof sendTrack.clone === 'function') {
      monitorTrack = sendTrack.clone();
      monitorTrack.enabled = true;
      monitorStream = new MediaStream([monitorTrack]);
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      source = ctx.createMediaStreamSource(monitorStream);
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1100;
      bandpass.Q.value = 0.7;

      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;

      source.connect(bandpass);
      bandpass.connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      timer = setInterval(() => {
        if (stopped || !analyser) return;
        if (ctx?.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        analyser.getFloatTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          sumSq += buf[i] * buf[i];
        }
        const rms = Math.sqrt(sumSq / buf.length);
        const now = Date.now();
        if (rms >= threshold) {
          lastVoiceAt = now;
        }
        const nextSpeaking = !forceMuted && (rms >= threshold || (lastVoiceAt > 0 && now - lastVoiceAt < hangoverMs));
        if (nextSpeaking !== speaking) {
          speaking = nextSpeaking;
          syncTrackEnabled();
          opts.onSpeakingChange?.(speaking, rms);
        } else {
          syncTrackEnabled();
        }
      }, 100);
    }
  } catch {
    monitorTrack?.stop();
    monitorTrack = null;
  }

  // Ensure initial track state matches settings
  if (!gateEnabled && sendTrack && !forceMuted) {
    sendTrack.enabled = true;
  }

  return {
    setGateEnabled: (enabled: boolean) => {
      gateEnabled = enabled;
      syncTrackEnabled();
    },
    setForceMuted: (muted: boolean) => {
      forceMuted = muted;
      if (muted && speaking) {
        speaking = false;
        opts.onSpeakingChange?.(false, 0);
      }
      syncTrackEnabled();
    },
    isSpeaking: () => speaking,
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      try { source?.disconnect(); } catch {}
      try { monitorTrack?.stop(); } catch {}
      try { void ctx?.close(); } catch {}
      source = null;
      analyser = null;
      monitorTrack = null;
      monitorStream = null;
      ctx = null;
    },
  };
}

/**
 * Pooled multi-peer audio level detector using a SINGLE AudioContext
 * so 4-seat Group Rooms detect who is actively speaking with near-zero overhead.
 */
export class GroupRemoteSpeechMonitor {
  private ctx: AudioContext | null = null;
  private entries = new Map<
    string,
    {
      stream: MediaStream;
      source: MediaStreamAudioSourceNode;
      analyser: AnalyserNode;
      buf: Float32Array<ArrayBuffer>;
      lastVoiceAt: number;
      speaking: boolean;
    }
  >();
  private timer: ReturnType<typeof setInterval> | null = null;
  private onUpdate: (speakingUids: Record<string, boolean>) => void;
  private threshold: number;
  private hangoverMs: number;

  constructor(
    onUpdate: (speakingUids: Record<string, boolean>) => void,
    threshold = 0.012,
    hangoverMs = 650
  ) {
    this.onUpdate = onUpdate;
    this.threshold = threshold;
    this.hangoverMs = hangoverMs;
  }

  syncStreams(streams: Record<string, MediaStream>) {
    const targetIds = new Set(Object.keys(streams));

    for (const uid of Array.from(this.entries.keys())) {
      const existing = this.entries.get(uid);
      if (!targetIds.has(uid) || existing?.stream !== streams[uid]) {
        try { existing?.source.disconnect(); } catch {}
        this.entries.delete(uid);
      }
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;

    for (const [uid, stream] of Object.entries(streams)) {
      if (this.entries.has(uid)) continue;
      if (!stream.getAudioTracks().length) continue;
      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
        }
        if (this.ctx.state === 'suspended') {
          void this.ctx.resume().catch(() => {});
        }
        const source = this.ctx.createMediaStreamSource(stream);
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.45;
        source.connect(analyser);
        this.entries.set(uid, {
          stream,
          source,
          analyser,
          buf: new Float32Array(new ArrayBuffer(analyser.fftSize * 4)),
          lastVoiceAt: 0,
          speaking: false,
        });
      } catch {}
    }

    if (this.entries.size > 0 && !this.timer) {
      this.timer = setInterval(() => this.tick(), 120);
    } else if (this.entries.size === 0) {
      this.stopTimer();
      this.onUpdate({});
    }
  }

  private tick() {
    if (!this.entries.size) return;
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    const now = Date.now();
    let changed = false;
    const nextMap: Record<string, boolean> = {};

    for (const [uid, entry] of this.entries.entries()) {
      entry.analyser.getFloatTimeDomainData(entry.buf);
      let sumSq = 0;
      for (let i = 0; i < entry.buf.length; i++) {
        sumSq += entry.buf[i] * entry.buf[i];
      }
      const rms = Math.sqrt(sumSq / entry.buf.length);
      if (rms >= this.threshold) {
        entry.lastVoiceAt = now;
      }
      const isNow = rms >= this.threshold || (entry.lastVoiceAt > 0 && now - entry.lastVoiceAt < this.hangoverMs);
      if (isNow !== entry.speaking) {
        entry.speaking = isNow;
        changed = true;
      }
      if (entry.speaking) {
        nextMap[uid] = true;
      }
    }

    if (changed) {
      this.onUpdate(nextMap);
    }
  }

  private stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  destroy() {
    this.stopTimer();
    for (const entry of this.entries.values()) {
      try { entry.source.disconnect(); } catch {}
    }
    this.entries.clear();
    try { void this.ctx?.close(); } catch {}
    this.ctx = null;
  }
}

export type RtcNetworkQuality = 'good' | 'fair' | 'poor' | 'reconnecting' | 'offline';

export function getNetworkQualityDisplayNe(quality: RtcNetworkQuality): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (quality === 'offline') {
    return { label: 'अफलाइन', dotClass: 'bg-rose-400', textClass: 'text-rose-200' };
  }
  if (quality === 'reconnecting') {
    return { label: 'पुनः जडान…', dotClass: 'bg-amber-400 animate-ping', textClass: 'text-amber-200' };
  }
  if (quality === 'poor') {
    return { label: 'कमजोर', dotClass: 'bg-rose-400', textClass: 'text-rose-200' };
  }
  if (quality === 'fair') {
    return { label: 'मध्यम', dotClass: 'bg-amber-400', textClass: 'text-amber-200' };
  }
  return { label: 'राम्रो', dotClass: 'bg-emerald-400', textClass: 'text-emerald-200' };
}

export function useNetworkOnlineStatus(): { online: boolean; reconnectingBanner: boolean } {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [reconnectingBanner, setReconnectingBanner] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const onOffline = () => {
      wasOfflineRef.current = true;
      setOnline(false);
      setReconnectingBanner(false);
    };
    const onOnline = () => {
      setOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setReconnectingBanner(true);
        if (clearTimer) clearTimeout(clearTimer);
        clearTimer = setTimeout(() => setReconnectingBanner(false), 4500);
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      if (clearTimer) clearTimeout(clearTimer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return { online, reconnectingBanner };
}

export function useRtcNetworkQuality(
  getPeers: () => Array<RTCPeerConnection | null | undefined>,
  active: boolean
): { quality: RtcNetworkQuality; rttMs: number | null } {
  const [quality, setQuality] = useState<RtcNetworkQuality>('good');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const getPeersRef = useRef(getPeers);
  getPeersRef.current = getPeers;

  useEffect(() => {
    if (!active) {
      setQuality(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'good');
      setRttMs(null);
      return;
    }

    let stopped = false;
    let busy = false;

    const sample = async () => {
      if (stopped || busy) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setQuality('offline');
        setRttMs(null);
        return;
      }
      const peers = getPeersRef.current().filter((p): p is RTCPeerConnection => Boolean(p));
      if (!peers.length) {
        setQuality('good');
        setRttMs(null);
        return;
      }
      const hasDisconnected = peers.some(
        (p) =>
          p.iceConnectionState === 'disconnected' ||
          p.iceConnectionState === 'failed' ||
          p.connectionState === 'disconnected' ||
          p.connectionState === 'failed'
      );
      if (hasDisconnected) {
        setQuality('reconnecting');
      }

      busy = true;
      try {
        let worstRttSec = 0;
        let worstLoss = 0;
        let gotRtt = false;
        for (const pc of peers) {
          try {
            const stats = await pc.getStats();
            stats.forEach((item: Record<string, any>) => {
              if (item.type === 'candidate-pair' && item.state === 'succeeded' && item.nominated) {
                const rtt = Number(item.currentRoundTripTime);
                if (Number.isFinite(rtt) && rtt >= 0) {
                  gotRtt = true;
                  worstRttSec = Math.max(worstRttSec, rtt);
                }
              }
              if (item.type === 'remote-inbound-rtp') {
                const fl = Number(item.fractionLost);
                if (Number.isFinite(fl) && fl >= 0) {
                  worstLoss = Math.max(worstLoss, fl);
                }
              }
              if (item.type === 'inbound-rtp') {
                const rec = Number(item.packetsReceived || 0);
                const lost = Number(item.packetsLost || 0);
                if (rec + lost > 20 && lost > 0) {
                  worstLoss = Math.max(worstLoss, lost / (rec + lost));
                }
              }
            });
          } catch {}
        }
        if (stopped) return;
        const measuredMs = gotRtt ? Math.round(worstRttSec * 1000) : null;
        setRttMs(measuredMs);
        if (hasDisconnected) {
          setQuality('reconnecting');
        } else if (worstRttSec > 0.42 || worstLoss > 0.08) {
          setQuality('poor');
        } else if (worstRttSec > 0.22 || worstLoss > 0.03) {
          setQuality('fair');
        } else {
          setQuality('good');
        }
      } finally {
        busy = false;
      }
    };

    void sample();
    const timer = setInterval(() => void sample(), 2500);
    window.addEventListener('online', sample);
    window.addEventListener('offline', sample);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', sample);
      window.removeEventListener('offline', sample);
    };
  }, [active]);

  return { quality, rttMs };
}
