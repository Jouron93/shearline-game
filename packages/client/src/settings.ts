/**
 * Player settings: volumes, sensitivity, invert Y, screen shake, HUD scale. Saved in localStorage,
 * applied live through the callbacks the game registers. Esc toggles the panel.
 */
export interface Settings {
  master: number;
  pulse: number;
  sfx: number;
  sensitivity: number;
  invertY: boolean;
  shake: boolean;
  hudScale: number;
  /** Vertical field of view in degrees (74 ≈ the "90" of Apex at 16:9). */
  fov: number;
  /** Go fullscreen when play starts, so the keyboard lock can swallow browser shortcuts. */
  fullscreen: boolean;
  /** Chat & voice: off mutes duo voice and hides whispers (CrazyGames DisableChat honours this). */
  chat: boolean;
}

const DEFAULTS: Settings = { master: 0.8, pulse: 0.35, sfx: 0.8, sensitivity: 1, invertY: false, shake: true, hudScale: 1, fov: 74, fullscreen: true, chat: true };
const HINT = `<kbd>Esc</kbd> closes · <kbd>WASD</kbd> move · <kbd>Space</kbd> jump · click fire · right mouse / <kbd>Q</kbd> Line · <kbd>F</kbd> saw · <kbd>E</kbd> loot · <kbd>B</kbd> bid · <kbd>G</kbd> board · <kbd>P</kbd> lever · <kbd>1–8</kbd> vote · <kbd>H</kbd> haunt · <kbd>M</kbd> stake`;
const KEY = "shearline.settings";

export class SettingsPanel {
  readonly value: Settings;
  private el: HTMLDivElement;
  private listeners: ((s: Settings) => void)[] = [];

  constructor(hint: string = HINT) {
    this.value = { ...DEFAULTS, ...SettingsPanel.load() };
    this.el = document.createElement("div");
    this.el.id = "settings";
    this.el.className = "panel";
    this.el.hidden = true;
    this.el.innerHTML = `<h3>SETTINGS</h3>
      ${this.slider("master", "Master volume", 0, 1, 0.01)}
      ${this.slider("pulse", "Pulse (music)", 0, 1, 0.01)}
      ${this.slider("sfx", "Effects", 0, 1, 0.01)}
      ${this.slider("sensitivity", "Mouse sensitivity", 0.2, 3, 0.05)}
      ${this.slider("fov", "Field of view", 60, 100, 1)}
      ${this.slider("hudScale", "HUD scale", 0.7, 1.4, 0.05)}
      ${this.toggle("invertY", "Invert Y")}
      ${this.toggle("shake", "Screen shake")}
      ${this.toggle("fullscreen", "Fullscreen on play")}
      ${this.toggle("chat", "Chat & duo voice")}
      <p>${hint}</p>`;
    document.getElementById("hud")!.appendChild(this.el);
    for (const input of this.el.querySelectorAll<HTMLInputElement>("input")) {
      input.addEventListener("input", () => {
        const k = input.name as keyof Settings;
        (this.value as unknown as Record<string, number | boolean>)[k] = input.type === "checkbox" ? input.checked : Number(input.value);
        this.save();
        this.emit();
      });
    }
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape") this.toggleOpen();
    });
  }

  private static load(): Partial<Settings> {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    } catch {
      return {};
    }
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  toggleOpen(): void {
    this.el.hidden = !this.el.hidden;
    if (!this.el.hidden) document.exitPointerLock?.();
  }

  /** Force a value from outside (a portal preference), saving and applying it. */
  force<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.value[key] = value;
    const input = this.el.querySelector<HTMLInputElement>(`input[name="${key}"]`);
    if (input) {
      if (input.type === "checkbox") input.checked = Boolean(value);
      else input.value = String(value);
    }
    this.save();
    this.emit();
  }

  onChange(fn: (s: Settings) => void): void {
    this.listeners.push(fn);
    fn(this.value);
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.value);
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* private mode: settings live for the session only */
    }
  }

  private slider(name: keyof Settings, label: string, min: number, max: number, step: number): string {
    return `<label>${label}<input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${this.value[name]}"></label>`;
  }

  private toggle(name: keyof Settings, label: string): string {
    return `<label><input type="checkbox" name="${name}" ${this.value[name] ? "checked" : ""}> ${label}</label>`;
  }
}
