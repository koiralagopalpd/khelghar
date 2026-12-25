import { useEffect, useRef, useState } from 'react';
import { apiUrl, getCloudflareAccessToken, isNativePlatform } from './cloudflareAuth';

export interface OpusTuneOptions {
  maxAverageBitrateBps?: number;
  maxPlaybackRate?: number;
  stereo?: boolean;
  useDtx?: boolean;
  useFec?: boolean;
  maxBandwidthKbps?: number;
  videoMaxBandwidthKbps?: number;
}

export const VOICE_CALL_BITRATE_BPS = 24_000;
export const GROUP_VOICE_BITRATE_BPS = 20_000;
export const MUSIC_CALL_BITRATE_BPS = 40_000;
export const POOR_NETWORK_VOICE_BITRATE_BPS = 14_000;
export const FAIR_NETWORK_VOICE_BITRATE_BPS = 18_000;
export const VIDEO_CALL_INITIAL_BITRATE_BPS = 320_000;
export const VIDEO_CALL_GOOD_BITRATE_BPS = 650_000;
export const VIDEO_CALL_FAIR_BITRATE_BPS = 280_000;
export const VIDEO_CALL_POOR_BITRATE_BPS = 120_000;
export const VIDEO_CALL_MAX_SDP_KBPS = 700;

export const FALLBACK_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

export interface CachedIceServersResult {
  iceServers: RTCIceServer[];
  hasTurnRelay: boolean;
  fetchedAt: number;
}

const ICE_CACHE_TTL_MS = 10 * 3600_000; // Refresh well before 24h Cloudflare TURN TTL
let cachedIceServers: CachedIceServersResult | null = null;
let inFlightIceFetch: Promise<CachedIceServersResult> | null = null;

function detectTurnRelay(servers: RTCIceServer[]): boolean {
  return servers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u.trim()));
  });
}

export function getCachedIceServersSync(): CachedIceServersResult {
  if (cachedIceServers && cachedIceServers.iceServers.length > 0) {
    return cachedIceServers;
  }
  return {
    iceServers: FALLBACK_STUN_SERVERS,
    hasTurnRelay: false,
    fetchedAt: 0,
  };
}

/**
 * Shared TURN/STUN loader with request coalescing, 10h caching, and bounded retry
 * so Private, Group, and Table calls never hammer /api/turn-credentials simultaneously
 * or silently stay STUN-only after a transient mobile network blip.
 */
export async function fetchCachedIceServers(forceRefresh = false): Promise<CachedIceServersResult> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedIceServers &&
    cachedIceServers.hasTurnRelay &&
    now - cachedIceServers.fetchedAt < ICE_CACHE_TTL_MS
  ) {
    return cachedIceServers;
  }
  if (inFlightIceFetch) {
    return inFlightIceFetch;
  }

  inFlightIceFetch = (async () => {
    const delays = [0, 500, 1200];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
      try {
        const token = getCloudflareAccessToken();
        const res = await fetch(apiUrl('/api/turn-credentials'), {
          credentials: 'include',
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.status === 429 || res.status === 503) {
          if (attempt === delays.length - 1) break;
          continue;
        }
        if (!res.ok) continue;
        const data = (await res.json()) as { iceServers?: RTCIceServer[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          const result: CachedIceServersResult = {
            iceServers: data.iceServers,
            hasTurnRelay: detectTurnRelay(data.iceServers),
            fetchedAt: Date.now(),
          };
          cachedIceServers = result;
          return result;
        }
      } catch {
        // Retry cleanly on transient network error or timeout
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (cachedIceServers && cachedIceServers.iceServers.length > 0) {
      return cachedIceServers;
    }
    return {
      iceServers: FALLBACK_STUN_SERVERS,
      hasTurnRelay: false,
      fetchedAt: 0,
    };
  })().finally(() => {
    inFlightIceFetch = null;
  });

  return inFlightIceFetch;
}

/**
 * Optimizes SDP for Messenger/WhatsApp-grade Opus voice calling:
 * - useinbandfec=1 (recovers lost packets on weak mobile networks)
 * - usedtx=1 (discontinuous transmission stops sending packets during silence without clipping words)
 * - ptime=20 (standard 20ms frame pacing avoids 10ms packet-overhead bloat on mobile data)
 * - maxaveragebitrate=20000..24000 (crisp wideband voice with low cellular usage)
 * - stereo=0 / sprop-stereo=0 (mono voice clarity; stereo=1 for music mode)
 */
export function tuneOpusSdp(sdp: string, options: OpusTuneOptions = {}): string {
  if (!sdp || typeof sdp !== 'string') return sdp;
  const maxAverageBitrateBps = Math.max(
    12_000,
    Math.min(64_000, Math.round(options.maxAverageBitrateBps ?? VOICE_CALL_BITRATE_BPS))
  );
  const maxPlaybackRate = Math.max(16_000, Math.min(48_000, Math.round(options.maxPlaybackRate ?? 24_000)));
  const stereo = Boolean(options.stereo);
  const useDtx = options.useDtx !== false;
  const useFec = options.useFec !== false;
  const maxBandwidthKbps = Math.max(
    20,
    Math.min(96, Math.round(options.maxBandwidthKbps ?? Math.ceil(maxAverageBitrateBps / 1000) + 10))
  );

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
    map.set('minptime', '20');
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

  const videoMaxBandwidthKbps =
    typeof options.videoMaxBandwidthKbps === 'number' && Number.isFinite(options.videoMaxBandwidthKbps)
      ? Math.max(120, Math.min(2500, Math.round(options.videoMaxBandwidthKbps)))
      : 0;

  const handledFmtp = new Set<string>();
  const out: string[] = [];
  let inAudioSection = false;
  let inVideoSection = false;
  let wroteAudioBandwidth = false;
  let wroteVideoBandwidth = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('m=')) {
      inAudioSection = line.startsWith('m=audio ');
      inVideoSection = line.startsWith('m=video ');
      wroteAudioBandwidth = false;
      wroteVideoBandwidth = false;
      out.push(line);
      continue;
    }

    if (inAudioSection && line.startsWith('b=AS:')) {
      out.push(`b=AS:${maxBandwidthKbps}`);
      wroteAudioBandwidth = true;
      continue;
    }

    if (inVideoSection && videoMaxBandwidthKbps > 0 && line.startsWith('b=AS:')) {
      out.push(`b=AS:${videoMaxBandwidthKbps}`);
      wroteVideoBandwidth = true;
      continue;
    }

    if (inAudioSection && line.startsWith('a=ptime:')) {
      out.push('a=ptime:20');
      continue;
    }

    if (inAudioSection && line.startsWith('c=') && !wroteAudioBandwidth) {
      out.push(line);
      out.push(`b=AS:${maxBandwidthKbps}`);
      wroteAudioBandwidth = true;
      continue;
    }

    if (inVideoSection && videoMaxBandwidthKbps > 0 && line.startsWith('c=') && !wroteVideoBandwidth) {
      out.push(line);
      out.push(`b=AS:${videoMaxBandwidthKbps}`);
      wroteVideoBandwidth = true;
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

export function getAdaptiveAudioBitrateBps(
  quality: RtcNetworkQuality | 'moderate',
  baseBitrateBps = VOICE_CALL_BITRATE_BPS,
  isMusic = false
): number {
  if (isMusic) {
    if (quality === 'poor') return 24_000;
    if (quality === 'fair' || quality === 'moderate') return 32_000;
    return MUSIC_CALL_BITRATE_BPS;
  }
  if (quality === 'poor') return Math.min(baseBitrateBps, POOR_NETWORK_VOICE_BITRATE_BPS);
  if (quality === 'fair' || quality === 'moderate') return Math.min(baseBitrateBps, FAIR_NETWORK_VOICE_BITRATE_BPS);
  return baseBitrateBps;
}

/**
 * Prefers universally stable hardware/software WebRTC video codecs across all Android WebViews
 * (VP8 first, then H264, keeping RTX/RED/ULPFEC packet-loss recovery codecs intact)
 * to avoid VP9/AV1 hardware decoder stalls on mid-range mobile chipsets.
 */
export function preferStableVideoCodec(pc: RTCPeerConnection | null | undefined): void {
  if (!pc) return;
  try {
    const getCaps = (RTCRtpReceiver as typeof RTCRtpReceiver & {
      getCapabilities?: (kind: string) => { codecs?: RTCRtpCodec[] } | null;
    }).getCapabilities;
    if (typeof getCaps !== 'function') return;
    const codecs = getCaps('video')?.codecs;
    if (!codecs || !codecs.length) return;

    const score = (c: RTCRtpCodec): number => {
      const mime = (c.mimeType || '').toLowerCase();
      if (mime === 'video/vp8') return 0;
      if (mime === 'video/h264') return 1;
      if (mime === 'video/rtx' || mime === 'video/red' || mime === 'video/ulpfec') return 2;
      return 3;
    };

    const sorted = [...codecs].sort((a, b) => score(a) - score(b));
    for (const transceiver of pc.getTransceivers()) {
      const isVideo =
        transceiver.sender?.track?.kind === 'video' ||
        transceiver.receiver?.track?.kind === 'video';
      if (!isVideo) continue;
      if (typeof transceiver.setCodecPreferences === 'function') {
        try {
          transceiver.setCodecPreferences(sorted);
        } catch {}
      }
    }
  } catch {}
}

/**
 * Applies explicit encoder maxBitrate + high packet priority on outgoing audio RTCRtpSenders.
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
        const enc = params.encodings[0] as RTCRtpEncodingParameters & {
          priority?: string;
          networkPriority?: string;
        };
        enc.priority = 'high';
        enc.networkPriority = 'high';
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
  resume: () => void;
  stop: () => void;
}

/**
 * Safe, non-destructive Voice Activity Detector (VAD) for group/table voice:
 * - Relies on Opus usedtx=1 for silence bandwidth suppression so syllables NEVER clip
 *   and a suspended mobile AudioContext can NEVER permanently hard-mute the user's mic.
 * - Uses adaptive noise-floor tracking purely for crisp speaking-ring indicators
 *   and optional gentle soft-gating ONLY when AudioContext is verified 'running'.
 */
export function createLocalMicVadController(opts: {
  stream: MediaStream;
  threshold?: number;
  hangoverMs?: number;
  gateEnabled?: boolean;
  onSpeakingChange?: (speaking: boolean, level: number) => void;
}): LocalMicVadController {
  const sendTrack = opts.stream.getAudioTracks()[0] || null;
  const minThreshold = opts.threshold ?? 0.011;
  const hangoverMs = opts.hangoverMs ?? 800;
  let gateEnabled = opts.gateEnabled !== false;
  let forceMuted = false;
  let speaking = false;
  let lastVoiceAt = 0;
  let noiseFloor = 0.004;
  let stopped = false;

  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const syncTrackEnabled = () => {
    if (!sendTrack) return;
    // Never hard-gate sendTrack.enabled=false on VAD: Opus usedtx=1 already suppresses
    // silence at the codec layer with zero word clipping and zero stuck-mute risk on WebView.
    sendTrack.enabled = !forceMuted;
  };

  // Start open immediately
  syncTrackEnabled();

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (AudioCtx && sendTrack) {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      source = ctx.createMediaStreamSource(new MediaStream([sendTrack]));
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      timer = setInterval(() => {
        if (stopped || !analyser) return;
        if (ctx?.state === 'suspended') {
          void ctx.resume().catch(() => {});
          // Keep audio flowing & avoid false silence readout while AudioContext is suspended
          if (speaking && !gateEnabled) {
            speaking = false;
            opts.onSpeakingChange?.(false, 0);
          }
          syncTrackEnabled();
          return;
        }
        analyser.getFloatTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          sumSq += buf[i] * buf[i];
        }
        const rms = Math.sqrt(sumSq / buf.length);
        // Track rolling ambient noise floor softly so quiet & deep voices still register cleanly
        if (rms < noiseFloor) {
          noiseFloor = noiseFloor * 0.85 + rms * 0.15;
        } else if (rms < noiseFloor * 2.2) {
          noiseFloor = noiseFloor * 0.96 + rms * 0.04;
        }
        const adaptiveThreshold = Math.max(minThreshold, Math.min(0.04, noiseFloor * 2.4));
        const now = Date.now();
        if (rms >= adaptiveThreshold) {
          lastVoiceAt = now;
        }
        const nextSpeaking =
          !forceMuted &&
          (rms >= adaptiveThreshold || (lastVoiceAt > 0 && now - lastVoiceAt < hangoverMs));
        if (nextSpeaking !== speaking) {
          speaking = nextSpeaking;
          opts.onSpeakingChange?.(speaking, rms);
        }
        syncTrackEnabled();
      }, 100);
    }
  } catch {
    // Codec DTX handles silence cleanly even without AnalyserNode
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
    resume: () => {
      if (ctx?.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      syncTrackEnabled();
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      try {
        source?.disconnect();
      } catch {}
      try {
        void ctx?.close();
      } catch {}
      source = null;
      analyser = null;
      ctx = null;
    },
  };
}

/**
 * Pooled multi-peer audio level detector using a SINGLE AudioContext
 * so Group/Table Rooms detect who is actively speaking with near-zero overhead.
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

  resume() {
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  syncStreams(streams: Record<string, MediaStream>) {
    const targetIds = new Set(Object.keys(streams));

    for (const uid of Array.from(this.entries.keys())) {
      const existing = this.entries.get(uid);
      if (!targetIds.has(uid) || existing?.stream !== streams[uid]) {
        try {
          existing?.source.disconnect();
        } catch {}
        this.entries.delete(uid);
      }
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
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
      return;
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
      const isNow =
        rms >= this.threshold || (entry.lastVoiceAt > 0 && now - entry.lastVoiceAt < this.hangoverMs);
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
      try {
        entry.source.disconnect();
      } catch {}
    }
    this.entries.clear();
    try {
      void this.ctx?.close();
    } catch {}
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

/**
 * Sets a low-latency adaptive receiver jitter buffer hint on incoming audio receivers
 * (supported on modern Chromium/WebRTC) for snappier real-time conversation.
 */
export function applyLowLatencyPlayout(
  pc: RTCPeerConnection | null | undefined,
  targetMs = 60
): void {
  if (!pc) return;
  const clampedMs = Math.max(20, Math.min(250, Math.round(targetMs)));
  const clampedSec = clampedMs / 1000;
  try {
    for (const receiver of pc.getReceivers()) {
      if (receiver.track?.kind !== 'audio') continue;
      const r = receiver as RTCRtpReceiver & {
        jitterBufferTarget?: number | null;
        playoutDelayHint?: number;
      };
      try {
        if ('jitterBufferTarget' in r) {
          r.jitterBufferTarget = clampedMs;
        }
      } catch {}
      try {
        if ('playoutDelayHint' in r) {
          r.playoutDelayHint = clampedSec;
        }
      } catch {}
    }
  } catch {}
}

let sharedPlaybackAudioCtx: AudioContext | null = null;
function getSharedPlaybackAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedPlaybackAudioCtx && sharedPlaybackAudioCtx.state !== 'closed') {
    return sharedPlaybackAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedPlaybackAudioCtx = new AudioCtx();
    return sharedPlaybackAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Attaches a remote WebRTC MediaStream to an <audio> element with studio-grade voice leveling:
 * - Native Android WebView: binds raw stream directly so Chromium's hardware AEC,
 *   MODE_IN_COMMUNICATION, and STREAM_VOICE_CALL earpiece/speaker routing work untouched.
 * - Web / Desktop / PWA: routes audio through High-Pass (85Hz) -> DynamicsCompressor ->
 *   balanced makeup Gain (1.32x) so quiet speakers are clear and loud spikes are tamed.
 *   If AudioContext is suspended/unavailable, plays raw stream immediately with zero silence risk.
 */
export function attachNormalizedRemoteAudio(
  el: HTMLAudioElement,
  stream: MediaStream,
  opts?: {
    muted?: boolean;
    onPlaybackStarted?: () => void;
    onPlaybackBlocked?: () => void;
  }
): () => void {
  let cleaned = false;
  let source: MediaStreamAudioSourceNode | null = null;
  let highpass: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let makeupGain: GainNode | null = null;
  let dest: MediaStreamAudioDestinationNode | null = null;

  el.volume = 1.0;
  if (typeof opts?.muted === 'boolean') {
    el.muted = opts.muted;
  }

  const bindAndPlay = (targetStream: MediaStream) => {
    if (cleaned) return;
    if (el.srcObject !== targetStream) {
      el.srcObject = targetStream;
    }
    if (opts?.muted) return;
    void el
      .play()
      .then(() => opts?.onPlaybackStarted?.())
      .catch(() => opts?.onPlaybackBlocked?.());
  };

  const tryDirect = () => bindAndPlay(stream);
  el.onloadedmetadata = tryDirect;
  el.oncanplay = tryDirect;

  const canNormalize = !isNativePlatform() && stream.getAudioTracks().length > 0;
  if (!canNormalize) {
    tryDirect();
  } else {
    const ctx = getSharedPlaybackAudioCtx();
    if (!ctx) {
      tryDirect();
    } else if (ctx.state === 'running') {
      try {
        source = ctx.createMediaStreamSource(stream);
        highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 85;
        highpass.Q.value = 0.7;

        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.16;

        makeupGain = ctx.createGain();
        makeupGain.gain.value = 1.32;

        dest = ctx.createMediaStreamDestination();
        source.connect(highpass);
        highpass.connect(compressor);
        compressor.connect(makeupGain);
        makeupGain.connect(dest);

        bindAndPlay(dest.stream);
      } catch {
        tryDirect();
      }
    } else {
      // Never risk silent audio while AudioContext is suspended — play raw stream immediately,
      // then smoothly upgrade once the context resumes on user gesture.
      tryDirect();
      void ctx
        .resume()
        .then(() => {
          if (cleaned || ctx.state !== 'running') return;
          try {
            source = ctx.createMediaStreamSource(stream);
            highpass = ctx.createBiquadFilter();
            highpass.type = 'highpass';
            highpass.frequency.value = 85;
            highpass.Q.value = 0.7;

            compressor = ctx.createDynamicsCompressor();
            compressor.threshold.value = -24;
            compressor.knee.value = 18;
            compressor.ratio.value = 4;
            compressor.attack.value = 0.005;
            compressor.release.value = 0.16;

            makeupGain = ctx.createGain();
            makeupGain.gain.value = 1.32;

            dest = ctx.createMediaStreamDestination();
            source.connect(highpass);
            highpass.connect(compressor);
            compressor.connect(makeupGain);
            makeupGain.connect(dest);

            bindAndPlay(dest.stream);
          } catch {}
        })
        .catch(() => {});
    }
  }

  return () => {
    cleaned = true;
    el.onloadedmetadata = null;
    el.oncanplay = null;
    try {
      source?.disconnect();
    } catch {}
    try {
      highpass?.disconnect();
    } catch {}
    try {
      compressor?.disconnect();
    } catch {}
    try {
      makeupGain?.disconnect();
    } catch {}
    try {
      dest?.disconnect();
    } catch {}
  };
}
