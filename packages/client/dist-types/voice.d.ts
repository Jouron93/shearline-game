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
export declare class DuoVoice {
    private me;
    private ice;
    private send;
    private onState;
    private pc;
    private mic;
    private mate;
    private audio;
    private analyser;
    private ctx;
    private pending;
    muted: boolean;
    private _chatDisabled;
    /** The chat preference: off silences the mic regardless of the V toggle. */
    get chatDisabled(): boolean;
    set chatDisabled(v: boolean);
    /** The mate's current loudness, 0–1, for the HUD dot. */
    level: number;
    state: "off" | "connecting" | "live" | "failed";
    constructor(me: string, ice: () => RTCIceServer[], send: (s: Omit<Signal, "from">) => void, onState: (s: DuoVoice["state"]) => void);
    /** Called whenever the squad-mate id is known (or null when they leave). */
    setMate(id: string | null): Promise<void>;
    /** A signal from the mate, relayed by the server. */
    receive(s: Signal): Promise<void>;
    toggleMute(): boolean;
    private applyMute;
    private flush;
    private meter;
    /** Call once per frame to refresh `level`. */
    update(): void;
    private setState;
    private teardown;
    dispose(): void;
}
//# sourceMappingURL=voice.d.ts.map