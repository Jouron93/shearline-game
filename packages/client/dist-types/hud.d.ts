export declare class Hud {
    private timer;
    private phase;
    private left;
    private right;
    private feed;
    private center;
    private hintEl;
    private inviteEl;
    private ladderEl;
    private ladderKey;
    /**
     * The tower as a ladder on the right edge: nine cells, floor 0 at the bottom. Floors the
     * collapse front has taken are dark, the front itself burns, your floor is marked.
     */
    setLadder(front: number | undefined, you: number, holding: boolean): void;
    /** The invite button copies the duo link; it stays until a duo partner has joined. */
    setInvite(url: string, onCopied: () => void): void;
    hideInvite(): void;
    private lines;
    private hintText;
    /** One coaching line at a time, above the bottom panels; empty string clears it. */
    hint(html: string): void;
    static PHASES: string[];
    /** The timer counts to the next event that matters and the line under it says what to do. */
    setClock(t: number, to: number, line: string, danger?: boolean): void;
    setPlayer(html: string): void;
    setSide(html: string): void;
    log(text: string, cls?: string): void;
    showCenter(html: string | null): void;
}
//# sourceMappingURL=hud.d.ts.map