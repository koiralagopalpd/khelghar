import { apiUrl, getCloudflareAccessToken } from './cloudflareAuth';

export interface SfuTrackDescriptor {
  trackName: string;
  mid: string;
  kind: 'audio' | 'video';
}

export interface SfuTracksPayload {
  sessionId: string;
  tracks: SfuTrackDescriptor[];
}

export interface SfuProxyResult {
  ok: boolean;
  status: number;
  data: any;
}

const SFU_SID_RE = /^[A-Za-z0-9_-]{8,128}$/;

let cachedSfuAvailable: boolean | null = null;
let cachedSfuCheckedAt = 0;
let pendingHealthCheck: Promise<boolean> | null = null;
const HEALTH_TTL_MS = 5 * 60 * 1000;

export function isValidSfuSessionId(raw: unknown): raw is string {
  return typeof raw === 'string' && SFU_SID_RE.test(raw);
}

export function sanitizeSfuTracksPayload(raw: any): SfuTracksPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!isValidSfuSessionId(raw.sessionId)) return null;
  if (!Array.isArray(raw.tracks) || raw.tracks.length === 0 || raw.tracks.length > 6) return null;
  const tracks: SfuTrackDescriptor[] = [];
  for (const t of raw.tracks) {
    if (!t || typeof t !== 'object') return null;
    const trackName = typeof t.trackName === 'string' ? t.trackName.trim().slice(0, 120) : '';
    const mid = typeof t.mid === 'string' ? t.mid.trim().slice(0, 64) : '';
    const kind = t.kind === 'video' ? 'video' : t.kind === 'audio' ? 'audio' : '';
    if (!trackName || !mid || !kind) return null;
    tracks.push({ trackName, mid, kind });
  }
  return { sessionId: raw.sessionId, tracks };
}

/**
 * Checks `/api/health` for `realtimeSfu: true` (cached 5 minutes).
 * Never throws; returns `false` if unavailable or unset.
 */
export async function isRealtimeSfuAvailable(forceRefresh = false): Promise<boolean> {
  const now = Date.now();
  if (!forceRefresh && cachedSfuAvailable !== null && now - cachedSfuCheckedAt < HEALTH_TTL_MS) {
    return cachedSfuAvailable;
  }
  if (pendingHealthCheck && !forceRefresh) return pendingHealthCheck;
  pendingHealthCheck = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
    try {
      const res = await fetch(apiUrl('/api/health'), {
        credentials: 'include',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) {
        cachedSfuAvailable = false;
      } else {
        const data = (await res.json().catch(() => ({}))) as { realtimeSfu?: boolean };
        cachedSfuAvailable = Boolean(data?.realtimeSfu);
      }
    } catch {
      cachedSfuAvailable = false;
    } finally {
      if (timer) clearTimeout(timer);
      cachedSfuCheckedAt = Date.now();
      pendingHealthCheck = null;
    }
    return cachedSfuAvailable;
  })();
  return pendingHealthCheck;
}

export function getRealtimeSfuAvailableSync(): boolean {
  return cachedSfuAvailable === true;
}

export async function sfuApiFetch(
  method: 'GET' | 'POST' | 'PUT',
  subPath: string,
  body?: unknown
): Promise<SfuProxyResult> {
  const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
  if (!/^\/sessions\/(new|[A-Za-z0-9_-]{8,128}(\/(tracks\/new|tracks\/close|renegotiate))?)$/.test(cleanSub)) {
    return { ok: false, status: 400, data: { error: 'Invalid SFU path' } };
  }
  const token = getCloudflareAccessToken();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
  try {
    const res = await fetch(apiUrl(`/api/realtime/sfu${cleanSub}`), {
      method,
      credentials: 'include',
      ...(controller ? { signal: controller.signal } : {}),
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data?.code === 'SFU_NOT_CONFIGURED') {
      cachedSfuAvailable = false;
      cachedSfuCheckedAt = Date.now();
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'Network error' } };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Serialized Cloudflare Realtime SFU session manager for a single RTCPeerConnection.
 * Guarantees no two mutations (`/tracks/new`, `/renegotiate`, `/tracks/close`) overlap on one session.
 */
export class CloudflareSfuSession {
  public readonly pc: RTCPeerConnection;
  public sessionId = '';
  private closed = false;
  private queue: Promise<void> = Promise.resolve();
  private publishedByTrackId = new Map<string, SfuTrackDescriptor>();
  private subscribedKeys = new Set<string>();
  private remoteTrackToPeer = new Map<string, string>(); // remote trackName -> peerUid
  private midToPeer = new Map<string, string>(); // transceiver mid -> peerUid
  private onRemoteTrack?: (peerUid: string, track: MediaStreamTrack, stream: MediaStream) => void;

  constructor(
    iceServers: RTCIceServer[],
    opts?: {
      onRemoteTrack?: (peerUid: string, track: MediaStreamTrack, stream: MediaStream) => void;
    }
  ) {
    this.onRemoteTrack = opts?.onRemoteTrack;
    this.pc = new RTCPeerConnection({
      iceServers,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    this.pc.ontrack = (ev) => {
      if (this.closed) return;
      const mid = ev.transceiver?.mid || '';
      const peerUid = this.midToPeer.get(mid) || this.remoteTrackToPeer.get(ev.track.id) || '';
      if (!peerUid || !this.onRemoteTrack) return;
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      if (!stream.getTracks().includes(ev.track)) stream.addTrack(ev.track);
      this.onRemoteTrack(peerUid, ev.track, stream);
    };
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => {
      if (this.closed) throw new Error('SFU session closed');
      return fn();
    });
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async ensureSession(): Promise<string> {
    if (this.sessionId) return this.sessionId;
    return this.enqueue(async () => {
      if (this.sessionId) return this.sessionId;
      const res = await sfuApiFetch('POST', '/sessions/new', {});
      const sid = String(res.data?.sessionId || '');
      if (!res.ok || !isValidSfuSessionId(sid)) {
        throw new Error(String(res.data?.error || 'SFU session creation failed'));
      }
      this.sessionId = sid;
      return sid;
    });
  }

  async publishTracks(stream: MediaStream): Promise<SfuTracksPayload | null> {
    const sid = await this.ensureSession();
    return this.enqueue(async () => {
      const toPublish: Array<{ track: MediaStreamTrack; trackName: string; transceiver: RTCRtpTransceiver }> = [];
      for (const track of stream.getTracks()) {
        if (track.readyState !== 'live') continue;
        if (this.publishedByTrackId.has(track.id)) continue;
        const transceiver = this.pc.addTransceiver(track, { direction: 'sendonly' });
        const trackName = `${track.kind}-${track.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}`;
        toPublish.push({ track, trackName, transceiver });
      }
      if (!toPublish.length) {
        const existing = Array.from(this.publishedByTrackId.values());
        return existing.length ? { sessionId: sid, tracks: existing } : null;
      }

      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      const localDesc = this.pc.localDescription;
      if (!localDesc?.sdp) throw new Error('Local SDP missing');

      const trackPayload = toPublish.map((item) => ({
        location: 'local',
        mid: item.transceiver.mid || undefined,
        trackName: item.trackName,
      }));
      const res = await sfuApiFetch('POST', `/sessions/${sid}/tracks/new`, {
        sessionDescription: { type: 'offer', sdp: localDesc.sdp },
        tracks: trackPayload,
      });
      if (!res.ok) throw new Error(String(res.data?.error || 'SFU publish failed'));

      const answer = res.data?.sessionDescription;
      if (answer?.type === 'answer' && typeof answer.sdp === 'string') {
        await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
      }

      const respTracks = Array.isArray(res.data?.tracks) ? res.data.tracks : [];
      for (let i = 0; i < toPublish.length; i++) {
        const item = toPublish[i];
        const serverTrack = respTracks[i];
        const mid = String(serverTrack?.mid || item.transceiver.mid || '');
        if (!mid) continue;
        const desc: SfuTrackDescriptor = {
          trackName: String(serverTrack?.trackName || item.trackName),
          mid,
          kind: item.track.kind === 'video' ? 'video' : 'audio',
        };
        this.publishedByTrackId.set(item.track.id, desc);
      }
      const all = Array.from(this.publishedByTrackId.values());
      return all.length ? { sessionId: sid, tracks: all } : null;
    });
  }

  getPublishedPayload(): SfuTracksPayload | null {
    if (!this.sessionId) return null;
    const all = Array.from(this.publishedByTrackId.values());
    return all.length ? { sessionId: this.sessionId, tracks: all } : null;
  }

  async unpublishTrackKind(kind: 'audio' | 'video'): Promise<void> {
    if (!this.sessionId) return;
    await this.enqueue(async () => {
      const mids: string[] = [];
      for (const [trackId, desc] of Array.from(this.publishedByTrackId.entries())) {
        if (desc.kind === kind) {
          mids.push(desc.mid);
          this.publishedByTrackId.delete(trackId);
        }
      }
      if (!mids.length) return;
      await sfuApiFetch('PUT', `/sessions/${this.sessionId}/tracks/close`, {
        tracks: mids.map((mid) => ({ mid })),
        force: true,
      });
    });
  }

  async subscribePeerTracks(peerUid: string, payload: SfuTracksPayload): Promise<void> {
    if (payload.sessionId === this.sessionId) return;
    const sid = await this.ensureSession();
    return this.enqueue(async () => {
      const fresh = payload.tracks.filter(
        (t) => !this.subscribedKeys.has(`${payload.sessionId}:${t.trackName}`)
      );
      if (!fresh.length) return;

      const res = await sfuApiFetch('POST', `/sessions/${sid}/tracks/new`, {
        tracks: fresh.map((t) => ({
          location: 'remote',
          sessionId: payload.sessionId,
          trackName: t.trackName,
        })),
      });
      if (!res.ok) throw new Error(String(res.data?.error || 'SFU subscribe failed'));

      const respTracks = Array.isArray(res.data?.tracks) ? res.data.tracks : [];
      for (let i = 0; i < fresh.length; i++) {
        const src = fresh[i];
        const serverTrack = respTracks[i];
        const mid = String(serverTrack?.mid || '');
        if (serverTrack?.errorCode) continue;
        this.subscribedKeys.add(`${payload.sessionId}:${src.trackName}`);
        if (mid) this.midToPeer.set(mid, peerUid);
        this.remoteTrackToPeer.set(src.trackName, peerUid);
      }

      if (res.data?.requiresImmediateRenegotiation && res.data?.sessionDescription?.sdp) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(res.data.sessionDescription));
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        if (this.pc.localDescription?.sdp) {
          await sfuApiFetch('PUT', `/sessions/${sid}/renegotiate`, {
            sessionDescription: { type: 'answer', sdp: this.pc.localDescription.sdp },
          });
        }
      }
    });
  }

  async renegotiateIceRestart(): Promise<boolean> {
    if (!this.sessionId) return false;
    const sid = this.sessionId;
    return this.enqueue(async () => {
      if (this.pc.signalingState !== 'stable') {
        try {
          await this.pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit);
        } catch {}
      }
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      const localDesc = this.pc.localDescription;
      if (!localDesc?.sdp) return false;
      const res = await sfuApiFetch('PUT', `/sessions/${sid}/renegotiate`, {
        sessionDescription: { type: 'offer', sdp: localDesc.sdp },
      });
      if (!res.ok) return false;
      const answer = res.data?.sessionDescription;
      if (answer?.type === 'answer' && typeof answer.sdp === 'string') {
        await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
        return true;
      }
      return false;
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const sid = this.sessionId;
    const mids = Array.from(this.publishedByTrackId.values()).map((d) => d.mid);
    if (sid && mids.length) {
      void sfuApiFetch('PUT', `/sessions/${sid}/tracks/close`, {
        tracks: mids.map((mid) => ({ mid })),
        force: true,
      }).catch(() => {});
    }
    this.publishedByTrackId.clear();
    this.subscribedKeys.clear();
    this.midToPeer.clear();
    this.remoteTrackToPeer.clear();
    try {
      this.pc.ontrack = null;
      this.pc.close();
    } catch {}
  }
}
