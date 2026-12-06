/**
 * Portal adapter: CrazyGames SDK v3 when the page runs on a CrazyGames origin, no-ops elsewhere.
 * Full Launch wants gameplayStart/Stop, loadingStart/Stop and the DisableChat preference; the SDK
 * script is only injected on their domains so a self-hosted build never loads third-party code.
 */
interface CrazySdk {
    init(): Promise<void>;
    game: {
        gameplayStart(): void;
        gameplayStop(): void;
        loadingStart(): void;
        loadingStop(): void;
    };
    user?: {
        getUser?: () => Promise<{
            username?: string;
        } | null>;
        systemInfo?: {
            disableChat?: boolean;
        };
    };
}
declare global {
    interface Window {
        CrazyGames?: {
            SDK: CrazySdk;
        };
    }
}
export declare class Portal {
    private sdk;
    readonly onCrazyGames: boolean;
    disableChat: boolean;
    username: string | null;
    constructor();
    /** Loads and initialises the SDK on a portal origin; resolves either way. */
    init(): Promise<void>;
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
}
export {};
//# sourceMappingURL=portal.d.ts.map