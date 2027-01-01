import { vi } from "./strings";

type Obj = Record<string, unknown>;

const L = vi.form.labels;
const text = { text: {} };
const seconds = {
  number: { mode: "box", step: "any", unit_of_measurement: "s" },
};
const field = (name: string, selector: object, required = false) => ({
  label: L[name],
  required,
  selector,
});

const schema = [
  {
    name: "cameras",
    selector: {
      object: {
        multiple: true,
        label_field: "camera",
        fields: {
          camera: field("camera", text, true),
          name: field("name", text),
          entity: field("entity", { entity: { domain: "camera" } }),
          sub: field("sub", text),
          delay: field("delay", seconds),
          rec_delay: field("rec_delay", seconds),
        },
      },
    },
  },
  {
    name: "thumb_interval",
    selector: {
      number: { min: 5, mode: "box", unit_of_measurement: "s" },
    },
  },
  {
    type: "expandable",
    name: "advanced",
    title: L.advanced,
    flatten: true,
    schema: [
      { name: "instance_id", selector: text },
      { name: "delay", selector: seconds },
      { name: "rec_delay", selector: seconds },
      { name: "debug", selector: { boolean: {} } },
    ],
  },
  // Not flattened: its fields live under the suspect key.
  {
    type: "expandable",
    name: "suspect",
    title: L.suspect,
    schema: [
      { name: "from_zone", selector: text },
      { name: "without_zone", selector: text },
      { name: "since", selector: { number: { mode: "box" } } },
      { name: "label", selector: text },
    ],
  },
];

const ITEM_KEYS = ["camera", "name", "entity", "sub", "delay", "rec_delay"];
const SINGLE_KEYS = ["camera", "entity", "name", "sub", "sub_stream"];
const SUSPECT_KEYS = ["from_zone", "without_zone", "since", "label"];

const isObject = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const absent = (v: unknown) => v === undefined || v === null;

// Throws for any part of the config the form would not keep as written.
function assertConfig(config: unknown): void {
  const F = vi.form;
  if (!isObject(config)) throw new Error(F.unsupported("config"));
  const { cameras } = config;
  if (!absent(cameras) && !Array.isArray(cameras))
    throw new Error(F.unsupported("cameras"));
  const list: unknown[] = Array.isArray(cameras) ? cameras : [];
  if (list.length === 0 && SINGLE_KEYS.some((k) => !absent(config[k])))
    throw new Error(F.singleCamera);
  for (const c of list) {
    if (!isObject(c)) throw new Error(F.unsupported("cameras"));
    for (const k of Object.keys(c))
      if (!ITEM_KEYS.includes(k)) throw new Error(F.unsupported(k));
    for (const k of ["camera", "name", "entity", "sub"])
      if (!absent(c[k]) && typeof c[k] !== "string")
        throw new Error(F.unsupported(k));
    for (const k of ["delay", "rec_delay"])
      if (!absent(c[k]) && typeof c[k] !== "number")
        throw new Error(F.unsupported(k));
  }
  if (!absent(config.instance_id) && typeof config.instance_id !== "string")
    throw new Error(F.unsupported("instance_id"));
  for (const k of ["thumb_interval", "delay", "rec_delay"])
    if (!absent(config[k]) && typeof config[k] !== "number")
      throw new Error(F.unsupported(k));
  if (!absent(config.debug) && typeof config.debug !== "boolean")
    throw new Error(F.unsupported("debug"));
  const s = config.suspect;
  if (!absent(s)) {
    if (!isObject(s)) throw new Error(F.unsupported("suspect"));
    for (const k of Object.keys(s))
      if (!SUSPECT_KEYS.includes(k)) throw new Error(F.unsupported(k));
    if (!absent(s.since) && typeof s.since !== "number")
      throw new Error(F.unsupported("since"));
    for (const k of ["from_zone", "without_zone", "label"])
      if (!absent(s[k]) && typeof s[k] !== "string")
        throw new Error(F.unsupported(k));
  }
}

export function configForm() {
  return {
    schema,
    computeLabel: (s: { name: string }) => vi.form.labels[s.name],
    computeHelper: (s: { name: string }) => vi.form.helpers[s.name],
    assertConfig,
  };
}
