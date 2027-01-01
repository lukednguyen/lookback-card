export const FRIGATE_INSTANCE = "frigate";

const ROUTES = {
  go2rtc: (instance: string) => `/api/frigate/${instance}/go2rtc/ws/api/ws`,
  mse: (instance: string) => `/api/frigate/${instance}/mse/api/ws`,
} as const;

export interface HomeAssistant {
  callWS<T = unknown>(msg: {
    type: string;
    [key: string]: unknown;
  }): Promise<T>;
  states: Record<
    string,
    | {
        state?: string;
        attributes: {
          entity_picture?: string;
          friendly_name?: string;
          camera_name?: unknown;
          client_id?: unknown;
        };
      }
    | undefined
  >;
  themes?: { darkMode?: boolean };
  language?: string;
  connection?: unknown;
  hassUrl(path: string): string;
}

// Each segment of a URL path is encoded; numbers are already plain.
export function pathPart(value: string | number): string {
  return typeof value === "number" ? String(value) : encodeURIComponent(value);
}

export type PathInUse = keyof typeof ROUTES;

// Starts on go2rtc, falls back to mse after a socket failure before any frame,
// and keeps mse for the page session only once mse has delivered a frame.
export class StreamPath {
  private primaryFailed = false;
  private fallbackDelivered = false;

  get current(): PathInUse {
    return this.primaryFailed || this.fallbackDelivered ? "mse" : "go2rtc";
  }

  // Call on a socket error before the first frame of the engine using `current`.
  failed(): void {
    if (this.current === "go2rtc") this.primaryFailed = true;
    else if (!this.fallbackDelivered) this.primaryFailed = false;
  }

  // Call on the first frame of the engine using `current`.
  delivered(): void {
    if (this.current === "mse") this.fallbackDelivered = true;
  }
}

// Signed on every call, so each connect gets a fresh 30 s URL.
export async function liveUrl(
  hass: HomeAssistant,
  instanceId: string,
  route: PathInUse,
  stream: string,
): Promise<string> {
  const path = `${ROUTES[route](pathPart(instanceId))}?src=${encodeURIComponent(stream)}`;
  const signed = await hass.callWS<{ path: string }>({
    type: "auth/sign_path",
    path,
    expires: 30,
  });
  return hass.hassUrl(signed.path).replace(/^http/, "ws");
}

// A signed URL for a Frigate path, valid for `expires` seconds.
export async function signedUrl(
  hass: HomeAssistant,
  path: string,
  expires: number,
): Promise<string> {
  const signed = await hass.callWS<{ path: string }>({
    type: "auth/sign_path",
    path,
    expires,
  });
  return hass.hassUrl(signed.path);
}

// Only "unavailable" counts as offline; a missing entity is not marked.
export function isUnavailable(hass: HomeAssistant, entity: string): boolean {
  return hass.states[entity]?.state === "unavailable";
}

export function stillUrl(hass: HomeAssistant, entity: string): string | null {
  const picture = hass.states[entity]?.attributes.entity_picture;
  return picture ? hass.hassUrl(picture) : null;
}
