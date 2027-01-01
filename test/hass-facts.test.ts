import { describe, expect, it } from "vitest";
import type { HomeAssistant } from "../src/ha";
import { factsChanged, hassFacts } from "../src/hass-facts";

const call = <T = unknown>(): Promise<T> => Promise.reject(new Error("unused"));
const url = (path: string): string => path;
const connection = { id: 1 };

function hass(over: Partial<HomeAssistant> = {}): HomeAssistant {
  return {
    callWS: call,
    hassUrl: url,
    connection,
    language: "en",
    themes: { darkMode: false },
    states: {
      "camera.front_door": {
        state: "streaming",
        attributes: {
          entity_picture: "/api/camera_proxy/camera.front_door?token=a",
          friendly_name: "Front door",
        },
      },
      "sensor.power": { state: "12", attributes: {} },
    },
    ...over,
  };
}

const ids = ["camera.front_door"];

function changed(prev: HomeAssistant | null, next: HomeAssistant): boolean {
  return factsChanged(
    prev === null ? null : hassFacts(prev, ids),
    hassFacts(next, ids),
  );
}

describe("factsChanged", () => {
  it("always renders for the first hass", () => {
    expect(changed(null, hass())).toBe(true);
  });

  it("skips a hass change that only touches an unrelated entity", () => {
    const next = hass({
      states: {
        ...hass().states,
        "sensor.power": { state: "99", attributes: {} },
      },
    });
    expect(changed(hass(), next)).toBe(false);
  });

  it("renders when a configured camera changes state", () => {
    const base = hass();
    const next = hass({
      states: {
        ...base.states,
        "camera.front_door": {
          state: "unavailable",
          attributes: {
            entity_picture: "/api/camera_proxy/camera.front_door?token=a",
            friendly_name: "Front door",
          },
        },
      },
    });
    expect(changed(base, next)).toBe(true);
  });

  it("renders when the entity picture token rotates", () => {
    const base = hass();
    const next = hass({
      states: {
        ...base.states,
        "camera.front_door": {
          state: "streaming",
          attributes: {
            entity_picture: "/api/camera_proxy/camera.front_door?token=b",
            friendly_name: "Front door",
          },
        },
      },
    });
    expect(changed(base, next)).toBe(true);
  });

  it("renders when the friendly name changes", () => {
    const base = hass();
    const next = hass({
      states: {
        ...base.states,
        "camera.front_door": {
          state: "streaming",
          attributes: {
            entity_picture: "/api/camera_proxy/camera.front_door?token=a",
            friendly_name: "Porch",
          },
        },
      },
    });
    expect(changed(base, next)).toBe(true);
  });

  it("renders when the camera entity appears or disappears", () => {
    expect(changed(hass({ states: {} }), hass())).toBe(true);
    expect(changed(hass(), hass({ states: {} }))).toBe(true);
  });

  it("renders when the dark mode, language or connection changes", () => {
    expect(changed(hass(), hass({ themes: { darkMode: true } }))).toBe(true);
    expect(changed(hass(), hass({ language: "vi" }))).toBe(true);
    expect(changed(hass(), hass({ connection: { id: 2 } }))).toBe(true);
  });

  it("renders when the callWS or hassUrl function is replaced", () => {
    expect(
      changed(
        hass(),
        hass({
          callWS: <T = unknown>(): Promise<T> =>
            Promise.reject(new Error("other")),
        }),
      ),
    ).toBe(true);
    expect(changed(hass(), hass({ hassUrl: (p) => `x${p}` }))).toBe(true);
  });
});
