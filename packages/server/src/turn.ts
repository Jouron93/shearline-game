/**
 * ICE servers for duo voice. STUN is free and unlimited; Cloudflare Realtime TURN credentials are
 * minted per client (short-lived) when the key id and API token are in the environment. Without
 * them the duo still connects on most home networks over STUN alone.
 */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const STUN: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

let cache: { servers: IceServer[]; until: number } | null = null;

export async function iceServers(): Promise<IceServer[]> {
  const keyId = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!keyId || !token) return STUN;
  if (cache && Date.now() < cache.until) return cache.servers;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ ttl: 3600 }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`turn credentials ${res.status}`);
    const body = (await res.json()) as { iceServers?: IceServer[] | IceServer };
    const turn = Array.isArray(body.iceServers) ? body.iceServers : body.iceServers ? [body.iceServers] : [];
    const servers = [...STUN, ...turn];
    cache = { servers, until: Date.now() + 50 * 60_000 };
    return servers;
  } catch (err) {
    console.warn(`[turn] falling back to STUN only: ${(err as Error).message}`);
    return STUN;
  } finally {
    clearTimeout(timer);
  }
}
