export class Hud {
  private timer = document.getElementById("timer")!;
  private phase = document.getElementById("phase")!;
  private left = document.getElementById("left")!;
  private right = document.getElementById("right")!;
  private feed = document.getElementById("feed")!;
  private center = document.getElementById("center")!;
  private hintEl = document.getElementById("hint")!;
  private inviteEl = document.getElementById("invite") as HTMLButtonElement;
  private ladderEl = document.getElementById("ladder")!;
  private ladderKey = "";

  /**
   * The tower as a ladder on the right edge: nine cells, floor 0 at the bottom. Floors the
   * collapse front has taken are dark, the front itself burns, your floor is marked.
   */
  setLadder(front: number | undefined, you: number, holding: boolean) {
    const key = `${front}|${you}|${holding}`;
    if (key === this.ladderKey) return;
    this.ladderKey = key;
    let html = "";
    for (let f = 8; f >= 0; f--) {
      const gone = front !== undefined ? f < front : !holding;
      const cls = (gone ? "gone" : front === f ? "front" : "") + (you === f ? " you" : "");
      html += `<i class="${cls.trim()}"><b>${f + 1}</b></i>`;
    }
    this.ladderEl.innerHTML = html;
  }

  /** The invite button copies the duo link; it stays until a duo partner has joined. */
  setInvite(url: string, onCopied: () => void) {
    this.inviteEl.hidden = false;
    this.inviteEl.onclick = () => {
      void navigator.clipboard?.writeText(url).then(onCopied, () => window.prompt("Copy this invite link", url));
    };
  }

  hideInvite() {
    this.inviteEl.hidden = true;
  }
  private lines: string[] = [];
  private hintText = "";

  /** One coaching line at a time, above the bottom panels; empty string clears it. */
  hint(html: string) {
    if (html === this.hintText) return;
    this.hintText = html;
    this.hintEl.innerHTML = html;
  }

  static PHASES = ["lobby — filling", "drop", "descend", "auction closed — climb", "pods launched", "results"];

  /** The timer counts to the next event that matters and the line under it says what to do. */
  setClock(t: number, to: number, line: string, danger = false) {
    const remaining = Math.max(0, to - t);
    const m = Math.floor(remaining / 60);
    const s = Math.floor(remaining % 60);
    this.timer.textContent = `${m}:${s.toString().padStart(2, "0")}`;
    if (this.phase.innerHTML !== line) this.phase.innerHTML = line;
    this.phase.classList.toggle("danger", danger);
  }

  setPlayer(html: string) {
    this.left.innerHTML = html;
  }

  setSide(html: string) {
    this.right.innerHTML = html;
  }

  log(text: string, cls = "") {
    this.lines.push(`<div class="${cls}">${text}</div>`);
    if (this.lines.length > 7) this.lines.shift();
    this.feed.innerHTML = this.lines.join("");
  }

  showCenter(html: string | null) {
    this.center.style.display = html ? "block" : "none";
    if (html) this.center.innerHTML = html;
  }
}
