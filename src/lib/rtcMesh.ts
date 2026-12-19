import {
  GROUP_VOICE_BITRATE_BPS,
  applyAudioSenderEncoding,
  applyLowLatencyPlayout,
  fetchCachedIceServers,
  getAdaptiveAudioBitrateBps,
  getCachedIceServersSync,
  setLocalDescriptionWithOpusTuning,
  type RtcNetworkQuality,
} from './webrtcAudio';

export interface ManagedPeerEntry {
  peerUid: string;
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  recoveryTimer: ReturnType<typeof setTimeout> | null;
  restartAttempts: number;
  lastSyncedTrackId: string | null;
  iceBatch: RTCIceCandidateInit[];
  iceFlushTimer: ReturnType<typeof setTimeout> | null;
}

export interface RtcMeshSignalSender {
  (toUid: string, signalType: 'offer' | 'answer' | 'ice' | 'ice_batch' | 'bye', payload?: unknown): void;
}

const RECONNECT_BACKOFF_MS = [300, 1500, 3500, 6500, 10000, 15000];

/**
 * Unified Messenger-grade Perfect Negotiation direction rule used across
 * Private 1-to-1, Group Rooms, and Table Voice.
 */
export function isPolitePeer(myUid: string, peerUid: string): boolean {
  return myUid > peerUid;
}

export function buildPeerConnectionConfig(iceServers: RTCIceServer[]): RTCConfiguration {
  return {
    iceServers,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    iceCandidatePoolSize: 2,
  };
}

/**
 * Syncs a local audio track onto an RTCPeerConnection ONLY when the track actually changed,
 * preventing redundant addTrack/removeTrack calls and signaling glare storms.
 */
export function syncManagedAudioTrack(
  entry: ManagedPeerEntry,
  stream: MediaStream | null,
  bitrateBps = GROUP_VOICE_BITRATE_BPS,
  allowCreateTransceiver = true
): void {
  const pc = entry.pc;
  const nextTrack = stream?.getAudioTracks()[0] || null;
  const nextTrackId = nextTrack ? nextTrack.id : null;

  if (entry.lastSyncedTrackId === nextTrackId) {
    // Track unchanged — avoid unnecessary renegotiation
    return;
  }

  const senders = pc.getSenders();
  const audioTransceiver = pc
    .getTransceivers()
    .find((t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio');
  const audioSender =
    audioTransceiver?.sender ||
    senders.find((s) => s.track?.kind === 'audio') ||
    senders.find((s) => s.track === null);

  if (nextTrack && stream) {
    if (audioSender) {
      if (audioTransceiver && audioTransceiver.direction === 'recvonly') {
        try {
          audioTransceiver.direction = 'sendrecv';
        } catch {}
      }
      void audioSender
        .replaceTrack(nextTrack)
        .then(() => applyAudioSenderEncoding(pc, bitrateBps))
        .catch(() => {});
      entry.lastSyncedTrackId = nextTrackId;
      return;
    }
    pc.addTrack(nextTrack, stream);
    void applyAudioSenderEncoding(pc, bitrateBps);
    entry.lastSyncedTrackId = nextTrackId;
    return;
  }

  // Switching to receive-only (mic off): prefer replaceTrack(null) so we never trigger unnecessary glare
  if (audioSender && audioSender.track) {
    void audioSender.replaceTrack(null).catch(() => {});
    entry.lastSyncedTrackId = null;
    return;
  }
  if (allowCreateTransceiver && pc.getTransceivers().length === 0) {
    try {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    } catch {}
  }
  entry.lastSyncedTrackId = null;
}

export function flushIceBatch(entry: ManagedPeerEntry, sendSignal: RtcMeshSignalSender): void {
  if (entry.iceFlushTimer) {
    clearTimeout(entry.iceFlushTimer);
    entry.iceFlushTimer = null;
  }
  if (!entry.iceBatch.length) return;
  const batch = entry.iceBatch.splice(0, 25);
  if (batch.length === 1) {
    sendSignal(entry.peerUid, 'ice', batch[0]);
  } else {
    sendSignal(entry.peerUid, 'ice_batch', batch);
  }
  if (entry.iceBatch.length > 0) {
    flushIceBatch(entry, sendSignal);
  }
}

export async function triggerManagedIceRestart(
  entry: ManagedPeerEntry,
  sendSignal: RtcMeshSignalSender,
  getLocalBitrate: () => number,
  stillValid: () => boolean
): Promise<void> {
  const pc = entry.pc;
  if (!stillValid()) return;
  if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') return;
  try {
    const ice = await fetchCachedIceServers();
    if (!stillValid()) return;
    try {
      pc.setConfiguration(buildPeerConnectionConfig(ice.iceServers));
    } catch {}
    if (pc.signalingState !== 'stable') {
      try {
        await pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit);
      } catch {}
    }
    entry.makingOffer = true;
    const offer = await pc.createOffer({ iceRestart: true });
    const bitrate = getLocalBitrate();
    await setLocalDescriptionWithOpusTuning(pc, offer, { maxAverageBitrateBps: bitrate });
    void applyAudioSenderEncoding(pc, bitrate);
    sendSignal(entry.peerUid, 'offer', pc.localDescription);
  } catch {
    // Caller schedules next retry
  } finally {
    entry.makingOffer = false;
  }
}

export function createManagedPeerEntry(opts: {
  peerUid: string;
  localStream: MediaStream | null;
  sendSignal: RtcMeshSignalSender;
  onRemoteStream: (peerUid: string, stream: MediaStream) => void;
  onIceConnected?: (peerUid: string) => void;
  getEntry: (peerUid: string) => ManagedPeerEntry | undefined;
  bitrateBps?: number;
}): ManagedPeerEntry {
  const bitrateBps = opts.bitrateBps ?? GROUP_VOICE_BITRATE_BPS;
  const cached = getCachedIceServersSync();
  const pc = new RTCPeerConnection(buildPeerConnectionConfig(cached.iceServers));

  const entry: ManagedPeerEntry = {
    peerUid: opts.peerUid,
    pc,
    makingOffer: false,
    ignoreOffer: false,
    isSettingRemoteAnswerPending: false,
    recoveryTimer: null,
    restartAttempts: 0,
    lastSyncedTrackId: null,
    iceBatch: [],
    iceFlushTimer: null,
  };

  syncManagedAudioTrack(entry, opts.localStream, bitrateBps, true);

  pc.onicecandidate = (e) => {
    if (!e.candidate) {
      flushIceBatch(entry, opts.sendSignal);
      return;
    }
    entry.iceBatch.push(e.candidate.toJSON());
    if (entry.iceBatch.length >= 16) {
      flushIceBatch(entry, opts.sendSignal);
      return;
    }
    if (!entry.iceFlushTimer) {
      entry.iceFlushTimer = setTimeout(() => flushIceBatch(entry, opts.sendSignal), 75);
    }
  };

  pc.ontrack = (e) => {
    const base = e.streams?.[0] || new MediaStream([e.track]);
    if (!base.getTracks().includes(e.track)) base.addTrack(e.track);
    applyLowLatencyPlayout(pc);
    const refresh = () => {
      opts.onRemoteStream(opts.peerUid, new MediaStream(base.getTracks()));
    };
    refresh();
    e.track.onunmute = refresh;
    e.track.onended = refresh;
  };

  const scheduleRecovery = (immediate = false) => {
    if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
    const delay = immediate
      ? 250
      : RECONNECT_BACKOFF_MS[Math.min(entry.restartAttempts, RECONNECT_BACKOFF_MS.length - 1)];
    entry.recoveryTimer = setTimeout(() => {
      entry.recoveryTimer = null;
      if (opts.getEntry(opts.peerUid) !== entry) return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') return;
      entry.restartAttempts += 1;
      void triggerManagedIceRestart(
        entry,
        opts.sendSignal,
        () => bitrateBps,
        () => opts.getEntry(opts.peerUid) === entry
      ).finally(() => {
        if (
          opts.getEntry(opts.peerUid) === entry &&
          pc.iceConnectionState !== 'connected' &&
          pc.iceConnectionState !== 'completed'
        ) {
          scheduleRecovery(false);
        }
      });
    }, delay);
  };

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      if (entry.recoveryTimer) {
        clearTimeout(entry.recoveryTimer);
        entry.recoveryTimer = null;
      }
      entry.restartAttempts = 0;
      opts.onIceConnected?.(opts.peerUid);
      return;
    }
    if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
      scheduleRecovery(pc.iceConnectionState === 'failed');
    }
  };

  pc.onnegotiationneeded = async () => {
    if (entry.makingOffer || entry.isSettingRemoteAnswerPending) return;
    if (pc.signalingState !== 'stable') return;
    try {
      entry.makingOffer = true;
      const offer = await pc.createOffer();
      await setLocalDescriptionWithOpusTuning(pc, offer, { maxAverageBitrateBps: bitrateBps });
      void applyAudioSenderEncoding(pc, bitrateBps);
      opts.sendSignal(opts.peerUid, 'offer', pc.localDescription);
    } catch {
      // Ignore transient glare errors; remote offer or recovery handles it
    } finally {
      entry.makingOffer = false;
    }
  };

  return entry;
}

export function closeManagedPeerEntry(entry: ManagedPeerEntry | undefined): void {
  if (!entry) return;
  if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
  if (entry.iceFlushTimer) clearTimeout(entry.iceFlushTimer);
  entry.recoveryTimer = null;
  entry.iceFlushTimer = null;
  entry.iceBatch = [];
  try {
    entry.pc.onnegotiationneeded = null;
    entry.pc.onicecandidate = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.ontrack = null;
    entry.pc.close();
  } catch {}
}

/**
 * Processes offer / answer / ice / ice_batch using strict WebRTC Perfect Negotiation
 * with explicit rollback on polite glare collision and state guards on answers.
 */
export async function handleManagedRtcSignal(opts: {
  myUid: string;
  entry: ManagedPeerEntry;
  signalType: string;
  payload: any;
  pendingIceMap: Map<string, RTCIceCandidateInit[]>;
  sendSignal: RtcMeshSignalSender;
  bitrateBps?: number;
}): Promise<void> {
  const { entry, signalType, payload, pendingIceMap, sendSignal, myUid } = opts;
  const pc = entry.pc;
  const peerUid = entry.peerUid;
  const bitrateBps = opts.bitrateBps ?? GROUP_VOICE_BITRATE_BPS;
  const polite = isPolitePeer(myUid, peerUid);

  const flushPendingIce = async () => {
    const queued = pendingIceMap.get(peerUid) || [];
    pendingIceMap.delete(peerUid);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(cand);
      } catch {}
    }
  };

  try {
    if (signalType === 'offer' && payload) {
      const readyForOffer =
        !entry.makingOffer && (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
      const offerCollision = !readyForOffer;
      entry.ignoreOffer = !polite && offerCollision;
      if (entry.ignoreOffer) return;

      if (offerCollision && pc.signalingState === 'have-local-offer') {
        try {
          await pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit);
        } catch {}
      }
      await pc.setRemoteDescription(new RTCSessionDescription(payload));
      await flushPendingIce();
      const answer = await pc.createAnswer();
      await setLocalDescriptionWithOpusTuning(pc, answer, { maxAverageBitrateBps: bitrateBps });
      void applyAudioSenderEncoding(pc, bitrateBps);
      sendSignal(peerUid, 'answer', pc.localDescription);
    } else if (signalType === 'answer' && payload) {
      if (pc.signalingState !== 'have-local-offer') return;
      entry.isSettingRemoteAnswerPending = true;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload));
        await flushPendingIce();
      } finally {
        entry.isSettingRemoteAnswerPending = false;
      }
    } else if ((signalType === 'ice' || signalType === 'ice_batch') && payload && !entry.ignoreOffer) {
      const candidates: RTCIceCandidateInit[] =
        signalType === 'ice_batch' && Array.isArray(payload) ? payload : [payload];
      if (pc.remoteDescription) {
        for (const cand of candidates) {
          if (cand && typeof cand.candidate === 'string') {
            await pc.addIceCandidate(cand).catch(() => {});
          }
        }
      } else {
        const list = pendingIceMap.get(peerUid) || [];
        for (const cand of candidates) {
          if (cand && typeof cand.candidate === 'string') list.push(cand);
        }
        pendingIceMap.set(peerUid, list.slice(-40));
      }
    }
  } catch {
    // Recovery loop retries cleanly on stuck ICE states
  }
}

export function adaptMeshAudioBitrate(
  peers: Iterable<ManagedPeerEntry>,
  quality: RtcNetworkQuality,
  baseBitrateBps = GROUP_VOICE_BITRATE_BPS
): void {
  const target = getAdaptiveAudioBitrateBps(quality, baseBitrateBps, false);
  for (const entry of peers) {
    void applyAudioSenderEncoding(entry.pc, target);
  }
}
