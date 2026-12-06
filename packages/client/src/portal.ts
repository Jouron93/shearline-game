/**
 * Portal adapter: CrazyGames SDK v3 when the page runs on a CrazyGames origin, no-ops elsewhere.
 * Full Launch wants gameplayStart/Stop, loadingStart/Stop and the DisableChat preference; the SDK
 * script is only injected on their domains so a self-hosted build never loads third-party code.
 */
interface CrazySdk {
  init(): Promise<void>;
  game: { gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void };
  user?: { getUser?: () => Promise<{ username?: string } | null>; systemInfo?: { disableChat?: boolean } };
}

declare global {
  interface Window {
    CrazyGames?: { SDK: CrazySdk };
  }
}

export class Portal {
  private sdk: CrazySdk | null = null;
  readonly onCrazyGames: boolean;
  disableChat = false;
  username: string | null = null;

  constructor() {
    this.onCrazyGames = /(^|\.)crazygames\.(com|[a-z]{2,3})$/.test(location.hostname) || /crazygames/.test(location.hostname);
  }

  /** Loads and initialises the SDK on a portal origin; resolves either way. */
  async init(): Promise<void> {
    if (!this.onCrazyGames) return;
    try {
      if (!window.CrazyGames) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://sdk.crazygames.com/crazygames-sdk-v3.js";
          s.onload = () => resolve();
          s.onerror = () => reject(new Error("sdk load failed"));
          document.head.appendChild(s);
        });
      }
      this.sdk = window.CrazyGames?.SDK ?? null;
      await this.sdk?.init();
      this.disableChat = !!this.sdk?.user?.systemInfo?.disableChat;
      const u = await this.sdk?.user?.getUser?.().catch(() => null);
      this.username = u?.username ?? null;
    } catch (err) {
      console.warn(`[portal] ${(err as Error).message}`);
      this.sdk = null;
    }
  }

  loadingStart(): void {
    this.sdk?.game.loadingStart();
  }

  loadingStop(): void {
    this.sdk?.game.loadingStop();
  }

  gameplayStart(): void {
    this.sdk?.game.gameplayStart();
  }

  gameplayStop(): void {
    this.sdk?.game.gameplayStop();
  }
}
