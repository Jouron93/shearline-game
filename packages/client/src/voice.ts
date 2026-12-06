/**
 * Duo voice: one WebRTC peer connection to your squad-mate, signalled through the room. The
 * lexically smaller session id makes the offer. Open mic, V toggles mute. The microphone is asked
 * for only once a duo exists, never on page load.
 */
export interface Signal {
  from: string;
  kind: "offer" | "answer" | "ice";
  sdp?: string;
  candidate?: RTCIceCandidateInit;
}

export class DuoVoice {
  private pc: RTCPeerConnection | null = null;
  private mic: MediaStream | null = null;
  private mate: string | null = null;
  private audio: HTMLAudioElement | null = null;
  private analyser: AnalyserNode | null = null;
  private ctx: AudioContext | null = null;
  private pending: RTCIceCandidateInit[] = [];
  muted = false;
  private _chatDisabled = false;
  /** The chat preference: off silences the mic regardless of the V toggle. */
  get chatDisabled(): boolean {
    return this._chatDisabled;
  }
  set chatDisabled(v: boolean) {
    this._chatDisabled = v;
    this.applyMute();
  }
  /** The mate's current loudness, 0–1, for the HUD dot. */
  level = 0;
  state: "off" | "connecting" | "live" | "failed" = "off";

  constructor(
    private me: string,
    private ice: () => RTCIceServer[],
    private send: (s: Omit<Signal, "from">) => void,
    private onState: (s: DuoVoice["state"]) => void,
  ) {}

  /** Called whenever the squad-mate id is known (or null when they leave). */
  async setMate(id: string | null): Promise<void> {
    if (id === this.mate) return;
    this.teardown();
    this.mate = id;
    if (!id) return;
    try {
      this.mic ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      this.setState("failed");
      return;
    }
    this.pc = new RTCPeerConnection({ iceServers: this.ice() });
    for (const track of this.mic.getAudioTracks()) {
      track.enabled = !this.muted && !this._chatDisabled;
      this.pc.addTrack(track, this.mic);
    }
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ kind: "ice", candidate: e.candidate.toJSON() });
    };
    this.pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      this.audio ??= document.createElement("audio");
      this.audio.autoplay = true;
      this.audio.srcObject = stream;
      void this.audio.play().catch(() => undefined);
      this.meter(stream);
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc?.connectionState;
      if (s === "connected") this.setState("live");
      else if (s === "failed" || s === "disconnected" || s === "closed") this.setState("failed");
    };
    this.setState("connecting");
    if (this.me < id) {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.send({ kind: "offer", sdp: offer.sdp ?? "" });
    }
  }

  /** A signal from the mate, relayed by the server. */
  async receive(s: Signal): Promise<void> {
    if (!this.pc || s.from !== this.mate) return;
    try {
      if (s.kind === "offer" && s.sdp) {
        await this.pc.setRemoteDescription({ type: "offer", sdp: s.sdp });
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.send({ kind: "answer", sdp: answer.sdp ?? "" });
        await this.flush();
      } else if (s.kind === "answer" && s.sdp) {
        await this.pc.setRemoteDescription({ type: "answer", sdp: s.sdp });
        await this.flush();
      } else if (s.kind === "ice" && s.candidate) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(s.candidate);
        else this.pending.push(s.candidate);
      }
    } catch (err) {
      console.warn(`[voice] ${(err as Error).message}`);
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyMute();
    return this.muted;
  }

  private applyMute(): void {
    for (const t of this.mic?.getAudioTracks() ?? []) t.enabled = !this.muted && !this._chatDisabled;
  }

  private async flush(): Promise<void> {
    for (const c of this.pending.splice(0)) await this.pc?.addIceCandidate(c).catch(() => undefined);
  }

  private meter(stream: MediaStream): void {
    try {
      this.ctx ??= new AudioContext();
      const src = this.ctx.createMediaStreamSource(stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      src.connect(this.analyser);
    } catch {
      this.analyser = null;
    }
  }

  /** Call once per frame to refresh `level`. */
  update(): void {
    if (!this.analyser) return;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += (v - 128) * (v - 128);
    this.level = Math.min(1, Math.sqrt(sum / data.length) / 40);
  }

  private setState(s: DuoVoice["state"]): void {
    if (s === this.state) return;
    this.state = s;
    this.onState(s);
  }

  private teardown(): void {
    this.pc?.close();
    this.pc = null;
    this.pending = [];
    this.analyser = null;
    this.level = 0;
    this.setState("off");
  }

  dispose(): void {
    this.teardown();
    for (const t of this.mic?.getAudioTracks() ?? []) t.stop();
    this.mic = null;
  }
}
