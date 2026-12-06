import nipplejs from "nipplejs";
import { pollPad } from "./gamepad.js";

/**
 * Keyboard + pointer-lock mouse, touch (a floating left stick for movement, the right half of
 * the screen for look, a right-thumb button cluster), or a gamepad polled once per frame.
 * Yaw/pitch accumulate; actions are edge-triggered per step.
 */
export class InputState {
  keys = new Set<string>();
  yaw = 0;
  pitch = -0.2;
  private mouseFire = false;
  private mouseLine = false;
  private padFire = false;
  private padLine = false;
  /** Left mouse or right trigger: hold to fire. */
  get firing(): boolean {
    return this.mouseFire || this.padFire;
  }
  /** Right mouse or left trigger: hold to fire and keep the anchor Line. */
  get lining(): boolean {
    return this.mouseLine || this.padLine;
  }
  readonly touch: boolean;
  /** A gamepad moved in the last 3 s: it owns movement and counts as captured input. */
  pad = false;
  /** Look multipliers from settings; invertY flips pitch. */
  sensitivity = 1;
  invertY = false;
  private pressedOnce = new Set<string>();
  private stick = { x: 0, z: 0 };
  private padHeld = new Set<string>();
  /** Aim-assist friction for the pad: 1 = none, 0.55 = crosshair over a target. Set per frame by main. */
  assist = 1;

  /**
   * Poll the gamepad: sticks integrate against dt (a stick is a rate), face buttons map onto the
   * same key codes the keyboard uses so the rest of the game needs no second path.
   */
  poll(dt: number): void {
    const snap = pollPad(this.sensitivity, typeof document === "undefined" || document.hasFocus());
    this.pad = snap.active;
    if (!snap.active) {
      for (const code of this.padHeld) this.keys.delete(code);
      this.padHeld.clear();
      this.padFire = false;
      this.padLine = false;
      if (!this.touch) this.stick = { x: 0, z: 0 };
      return;
    }
    this.yaw += snap.lookX * dt * this.assist;
    this.pitch = Math.max(-1.45, Math.min(1.45,this.pitch - snap.lookY * dt * this.assist * (this.invertY ? -1 : 1)));
    this.stick = { x: snap.moveX, z: snap.moveZ };
    this.padFire = snap.fire;
    this.padLine = snap.line;
    const held: [boolean, string][] = [[snap.jump, "Space"], [snap.saw, "KeyF"]];
    for (const [down, code] of held) {
      if (down && !this.padHeld.has(code)) {
        this.keys.add(code);
        this.pressedOnce.add(code);
        this.padHeld.add(code);
      } else if (!down && this.padHeld.has(code)) {
        this.keys.delete(code);
        this.padHeld.delete(code);
      }
    }
    const taps: [boolean, string][] = [[snap.loot, "KeyE"], [snap.bid, "KeyB"], [snap.pod, "KeyG"], [snap.haunt, "KeyH"]];
    for (const [tap, code] of taps) if (tap) this.pressedOnce.add(code);
    // Start opens the settings panel the way the keyboard does: it listens for the keydown.
    if (snap.menu) window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }));
  }

  constructor(private canvas: HTMLCanvasElement) {
    this.touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 0;
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressedOnce.add(e.code);
      if (["Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    if (this.touch) {
      this.setupTouch();
      return;
    }
    canvas.addEventListener("mousedown", (e) => {
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock();
        return;
      }
      if (e.button === 0) this.mouseFire = true;
      if (e.button === 2) this.mouseLine = true;
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouseFire = false;
      if (e.button === 2) this.mouseLine = false;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement !== canvas) return;
      const k = 0.0022 * this.sensitivity;
      this.yaw += e.movementX * k;
      this.pitch = Math.max(-1.45, Math.min(1.45,this.pitch - e.movementY * k * (this.invertY ? -1 : 1)));
    });
  }

  private setupTouch() {
    const hud = document.getElementById("hud")!;
    // Left half: a stick that appears under the thumb. 8% scaled radial dead zone, no snap.
    const zone = document.createElement("div");
    zone.id = "stickZone";
    hud.appendChild(zone);
    const manager = nipplejs.create({ zone, mode: "dynamic", color: "rgba(255,255,255,0.6)", size: 110, threshold: 0.08, multitouch: true, maxNumberOfJoysticks: 1 });
    manager.on("move", (evt) => {
      const data = evt.data;
      const f = Math.min(1, data.force);
      const dead = 0.08;
      const scaled = f <= dead ? 0 : (f - dead) / (1 - dead);
      this.stick = { x: Math.cos(data.angle.radian) * scaled, z: Math.sin(data.angle.radian) * scaled };
    });
    manager.on("end", () => {
      this.stick = { x: 0, z: 0 };
    });

    // Right half: drag to look. One pointer owns the look; buttons own their own pointers.
    const look = document.createElement("div");
    look.id = "lookZone";
    hud.appendChild(look);
    let lookId: number | null = null;
    let lx = 0;
    let ly = 0;
    look.addEventListener("pointerdown", (e) => {
      if (lookId !== null) return;
      lookId = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      look.setPointerCapture(e.pointerId);
    });
    look.addEventListener("pointermove", (e) => {
      if (e.pointerId !== lookId) return;
      const k = 0.006 * this.sensitivity;
      this.yaw += (e.clientX - lx) * k;
      this.pitch = Math.max(-1.45, Math.min(1.45,this.pitch - (e.clientY - ly) * k * (this.invertY ? -1 : 1)));
      lx = e.clientX;
      ly = e.clientY;
    });
    const endLook = (e: PointerEvent) => {
      if (e.pointerId === lookId) lookId = null;
    };
    look.addEventListener("pointerup", endLook);
    look.addEventListener("pointercancel", endLook);

    // Right-thumb cluster: hold buttons set flags, tap buttons fire a key once.
    const cluster = document.createElement("div");
    cluster.id = "cluster";
    hud.appendChild(cluster);
    const hold = (label: string, on: (down: boolean) => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        on(true);
      });
      const up = () => on(false);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      cluster.appendChild(b);
    };
    const tap = (label: string, code: string) => hold(label, (down) => {
      if (down) {
        this.keys.add(code);
        this.pressedOnce.add(code);
      } else this.keys.delete(code);
    });
    hold("FIRE", (d) => (this.mouseFire = d));
    hold("LINE", (d) => (this.mouseLine = d));
    tap("JUMP", "Space");
    tap("SAW", "KeyF");
    tap("LOOT", "KeyE");
    tap("BID", "KeyB");
    tap("POD", "KeyG");
  }

  get locked() {
    return this.touch || this.pad || document.pointerLockElement === this.canvas;
  }

  /** True once per key press. */
  once(code: string): boolean {
    if (this.pressedOnce.has(code)) {
      this.pressedOnce.delete(code);
      return true;
    }
    return false;
  }

  move(): { x: number; z: number } {
    if ((this.touch || this.pad) && (this.stick.x !== 0 || this.stick.z !== 0)) return { x: this.stick.x, z: this.stick.z };
    const x = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0);
    const z = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0);
    return { x, z };
  }
}
