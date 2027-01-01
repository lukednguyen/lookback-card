import type { HomeAssistant } from "./ha";

interface EntityFacts {
  state?: string;
  picture?: string;
  name?: string;
}

// The parts of hass the card reads. Calls that sign or open sockets read the newest hass object instead.
export interface HassFacts {
  auth: unknown[];
  language?: string;
  darkMode?: boolean;
  entities: Record<string, EntityFacts>;
}

export function hassFacts(
  hass: HomeAssistant,
  entities: readonly string[],
): HassFacts {
  const byId: Record<string, EntityFacts> = {};
  for (const id of entities) {
    const s = hass.states[id];
    byId[id] = {
      state: s?.state,
      picture: s?.attributes.entity_picture,
      name: s?.attributes.friendly_name,
    };
  }
  return {
    auth: [hass.connection, hass.callWS, hass.hassUrl],
    language: hass.language,
    darkMode: hass.themes?.darkMode,
    entities: byId,
  };
}

// True when a render is due: no earlier facts, or a read fact differs.
export function factsChanged(prev: HassFacts | null, next: HassFacts): boolean {
  if (prev === null) return true;
  if (
    prev.language !== next.language ||
    prev.darkMode !== next.darkMode ||
    prev.auth.length !== next.auth.length ||
    prev.auth.some((v, i) => !Object.is(v, next.auth[i]))
  )
    return true;
  const ids = Object.keys(next.entities);
  if (ids.length !== Object.keys(prev.entities).length) return true;
  return ids.some((id) => {
    const a = prev.entities[id];
    const b = next.entities[id];
    return (
      a === undefined ||
      b === undefined ||
      a.state !== b.state ||
      a.picture !== b.picture ||
      a.name !== b.name
    );
  });
}
