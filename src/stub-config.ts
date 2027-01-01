import { FRIGATE_INSTANCE, type HomeAssistant } from "./ha";

export interface StubConfig {
  instance_id?: string;
  cameras: { camera: string; entity?: string }[];
}

export function stubConfig(states: HomeAssistant["states"]): StubConfig {
  // Frigate cameras by entity id; client_id is the Frigate instance the camera belongs to.
  const frigate = Object.keys(states)
    .sort()
    .flatMap((id) => {
      const a = states[id]?.attributes;
      const name = a?.camera_name;
      if (!id.startsWith("camera.") || typeof name !== "string" || !name)
        return [];
      if (typeof a?.client_id !== "string") return [];
      return [{ id, name, client: a.client_id }];
    });
  // Only the first camera's instance is listed; the card takes one instance_id.
  const instance = frigate[0]?.client ?? FRIGATE_INSTANCE;
  // A duplicate name would make setConfig throw, so one entity per name.
  const found = new Map<string, string>();
  for (const { id, name, client } of frigate) {
    if (client !== instance) continue;
    if (!found.has(name) || id === `camera.${name}`) found.set(name, id);
  }
  const cameras = [...found]
    .sort(([, x], [, y]) => (x < y ? -1 : 1))
    .slice(0, 4)
    .map(([camera, entity]) =>
      entity === `camera.${camera}` ? { camera } : { camera, entity },
    );
  // No Frigate camera: an example name the user replaces.
  const list = cameras.length ? cameras : [{ camera: "front_door" }];
  return instance === FRIGATE_INSTANCE
    ? { cameras: list }
    : { instance_id: instance, cameras: list };
}
