import { describe, expect, it } from "vitest";
import {
  type HomeAssistant,
  isUnavailable,
  liveUrl,
  pathPart,
  StreamPath,
  stillUrl,
} from "../src/ha";

function fakeHass(): { hass: HomeAssistant; calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = [];
  const hass: HomeAssistant = {
    // The reply type is chosen by each caller, so the fake casts its one reply.
    callWS: <T>(msg: Record<string, unknown>) => {
      calls.push(msg);
      return Promise.resolve({ path: `${msg.path}&authSig=x` } as T);
    },
    states: {
      "camera.front_door": {
        attributes: {
          entity_picture: "/api/camera_proxy/camera.front_door?token=t",
        },
      },
    },
    hassUrl: (path: string) => `https://ha.example${path}`,
  };
  return { hass, calls };
}

describe("liveUrl", () => {
  it("signs the go2rtc path for the stream and returns a ws URL", async () => {
    const { hass, calls } = fakeHass();
    const url = await liveUrl(hass, "frigate", "go2rtc", "front_door");
    expect(calls).toEqual([
      {
        type: "auth/sign_path",
        path: "/api/frigate/frigate/go2rtc/ws/api/ws?src=front_door",
        expires: 30,
      },
    ]);
    expect(url).toBe(
      "wss://ha.example/api/frigate/frigate/go2rtc/ws/api/ws?src=front_door&authSig=x",
    );
  });

  it("uses the mse path as fallback and signs again on each call", async () => {
    const { hass, calls } = fakeHass();
    await liveUrl(hass, "frigate", "mse", "front_door_sub");
    await liveUrl(hass, "frigate", "mse", "front_door_sub");
    expect(calls.length).toBe(2);
    expect(calls[1]?.path).toBe(
      "/api/frigate/frigate/mse/api/ws?src=front_door_sub",
    );
  });
});

describe("liveUrl with a custom instance", () => {
  it("puts the instance id in the signed path", async () => {
    const { hass, calls } = fakeHass();
    await liveUrl(hass, "garage", "go2rtc", "back_yard");
    expect(calls[0]?.path).toBe(
      "/api/frigate/garage/go2rtc/ws/api/ws?src=back_yard",
    );
  });
});

describe("StreamPath", () => {
  it("tries go2rtc, then mse after a failure, and goes back to go2rtc if mse never delivers", () => {
    const p = new StreamPath();
    expect(p.current).toBe("go2rtc");
    p.failed();
    expect(p.current).toBe("mse");
    p.failed();
    expect(p.current).toBe("go2rtc");
  });

  it("keeps mse for the session once mse has delivered a frame", () => {
    const p = new StreamPath();
    p.failed();
    p.delivered();
    p.failed();
    expect(p.current).toBe("mse");
  });
});

describe("stillUrl", () => {
  it("returns the entity picture as a HA URL, or null without an entity", () => {
    const { hass } = fakeHass();
    expect(stillUrl(hass, "camera.front_door")).toBe(
      "https://ha.example/api/camera_proxy/camera.front_door?token=t",
    );
    expect(stillUrl(hass, "camera.missing")).toBeNull();
  });
});

describe("pathPart", () => {
  it("encodes a space and a slash in a name", () => {
    expect(pathPart("back yard/2")).toBe("back%20yard%2F2");
  });

  it("leaves numbers plain", () => {
    expect(pathPart(1798168800)).toBe("1798168800");
  });
});

describe("liveUrl with an unusual instance id", () => {
  it("signs the encoded path and keeps the query", async () => {
    const { hass, calls } = fakeHass();
    await liveUrl(hass, "my home/1", "mse", "front door");
    expect(calls).toEqual([
      {
        type: "auth/sign_path",
        path: "/api/frigate/my%20home%2F1/mse/api/ws?src=front%20door",
        expires: 30,
      },
    ]);
  });
});

describe("isUnavailable", () => {
  it("is true only for the unavailable state", () => {
    const { hass } = fakeHass();
    const states = {
      ...hass.states,
      "camera.gone": { state: "unavailable", attributes: {} },
      "camera.up": { state: "idle", attributes: {} },
    };
    const h = { ...hass, states };
    expect(isUnavailable(h, "camera.gone")).toBe(true);
    expect(isUnavailable(h, "camera.up")).toBe(false);
    expect(isUnavailable(h, "camera.missing")).toBe(false);
  });
});
