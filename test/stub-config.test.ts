import { describe, expect, it } from "vitest";
import { normalizeConfig } from "../src/config";
import type { HomeAssistant } from "../src/ha";
import { stubConfig } from "../src/stub-config";

type States = HomeAssistant["states"];

function cam(id: string, camera_name: unknown, client_id: unknown = "frigate") {
  return { [id]: { attributes: { camera_name, client_id } } };
}

function states(...parts: States[]): States {
  return Object.assign({}, ...parts);
}

describe("stubConfig", () => {
  it("lists the Frigate cameras sorted by entity id", () => {
    const s = stubConfig(
      states(cam("camera.patio", "patio"), cam("camera.garage", "garage")),
    );
    expect(s).toEqual({ cameras: [{ camera: "garage" }, { camera: "patio" }] });
  });

  it("skips entities that are not cameras", () => {
    const s = stubConfig(
      states(cam("sensor.front_door", "front_door"), cam("camera.a", "a")),
    );
    expect(s.cameras).toEqual([{ camera: "a" }]);
  });

  it("skips a camera without a string camera_name or client_id", () => {
    const s = stubConfig(
      states(
        cam("camera.none", undefined),
        cam("camera.empty", ""),
        cam("camera.number", 3),
        cam("camera.noclient", "noclient", null),
        cam("camera.ok", "ok"),
      ),
    );
    expect(s.cameras).toEqual([{ camera: "ok" }]);
  });

  it("gives entity only when it is not camera.<name>", () => {
    const s = stubConfig(
      states(cam("camera.side_yard", "yard"), cam("camera.back", "back")),
    );
    expect(s.cameras).toEqual([
      { camera: "back" },
      { camera: "yard", entity: "camera.side_yard" },
    ]);
  });

  it("keeps a duplicate name once, preferring camera.<name>", () => {
    const s = stubConfig(
      states(cam("camera.a_old", "front"), cam("camera.front", "front")),
    );
    expect(s.cameras).toEqual([{ camera: "front" }]);
  });

  it("lists at most four cameras", () => {
    const s = stubConfig(
      states(
        cam("camera.a", "a"),
        cam("camera.b", "b"),
        cam("camera.c", "c"),
        cam("camera.d", "d"),
        cam("camera.e", "e"),
      ),
    );
    expect(s.cameras.map((c) => c.camera)).toEqual(["a", "b", "c", "d"]);
  });

  it("lists only the instance of the first camera", () => {
    const s = stubConfig(
      states(
        cam("camera.a", "a", "frigate"),
        cam("camera.b", "b", "other"),
        cam("camera.c", "c", "frigate"),
      ),
    );
    expect(s).toEqual({ cameras: [{ camera: "a" }, { camera: "c" }] });
  });

  it("adds instance_id when it is not frigate", () => {
    const s = stubConfig(states(cam("camera.a", "a", "nvr")));
    expect(s).toEqual({ instance_id: "nvr", cameras: [{ camera: "a" }] });
  });

  it("gives an example camera when no Frigate camera exists", () => {
    expect(stubConfig({})).toEqual({ cameras: [{ camera: "front_door" }] });
  });

  it("gives a config that normalizeConfig accepts", () => {
    const shapes: States[] = [
      {},
      states(cam("camera.front", "front"), cam("camera.a_old", "front")),
      states(
        cam("camera.a", "a", "nvr"),
        cam("camera.b", "b", "nvr"),
        cam("camera.c", "c", "nvr"),
        cam("camera.d", "d", "nvr"),
        cam("camera.e", "e", "nvr"),
      ),
    ];
    for (const s of shapes) {
      const config = { type: "custom:lookback-card", ...stubConfig(s) };
      expect(() => normalizeConfig(config)).not.toThrow();
    }
  });
});
