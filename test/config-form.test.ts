import { describe, expect, it } from "vitest";
import { configForm } from "../src/config-form";
import { vi } from "../src/strings";
import { stubConfig } from "../src/stub-config";

const type = "custom:lookback-card";
const check = (config: unknown) => configForm().assertConfig(config);

const rec = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

describe("assertConfig accepts", () => {
  it("a config with no cameras", () => {
    expect(() => check({ type })).not.toThrow();
  });

  it("a list of cameras with every key", () => {
    expect(() =>
      check({
        type,
        cameras: [
          {
            camera: "front",
            name: "Front",
            entity: "camera.front",
            sub: "front_sub",
            delay: 0.5,
            rec_delay: 2,
          },
        ],
        thumb_interval: 8,
        instance_id: "nvr",
        delay: 1,
        rec_delay: 3,
        debug: true,
      }),
    ).not.toThrow();
  });

  it("a suspect flag", () => {
    expect(() =>
      check({
        type,
        cameras: [{ camera: "a" }],
        suspect: {
          from_zone: "a",
          without_zone: "b",
          since: 0,
          label: "Nghi",
        },
      }),
    ).not.toThrow();
  });

  it("an unknown top-level key", () => {
    expect(() =>
      check({ type, cameras: [{ camera: "a" }], extra: 1 }),
    ).not.toThrow();
  });

  it("the stub config", () => {
    const stub = stubConfig({});
    expect(() => check({ type, ...stub })).not.toThrow();
  });
});

describe("assertConfig refuses", () => {
  const refuse = (config: unknown, message: string) =>
    expect(() => check(config)).toThrow(new Error(message));

  it("a single-camera config", () => {
    refuse({ type, camera: "front" }, vi.form.singleCamera);
  });

  it("a sub_stream in a camera item", () => {
    refuse(
      { type, cameras: [{ camera: "a", sub_stream: "a_sub" }] },
      vi.form.unsupported("sub_stream"),
    );
  });

  it("an unknown key in a camera item", () => {
    refuse(
      { type, cameras: [{ camera: "a", extra: 1 }] },
      vi.form.unsupported("extra"),
    );
  });

  it("a quoted thumb_interval", () => {
    refuse(
      { type, cameras: [{ camera: "a" }], thumb_interval: "12" },
      vi.form.unsupported("thumb_interval"),
    );
  });

  it("a debug that is not a boolean", () => {
    refuse(
      { type, cameras: [{ camera: "a" }], debug: "true" },
      vi.form.unsupported("debug"),
    );
  });

  it("an unknown suspect key", () => {
    refuse(
      {
        type,
        cameras: [{ camera: "a" }],
        suspect: { from_zone: "a", without_zone: "b", extra: 1 },
      },
      vi.form.unsupported("extra"),
    );
  });

  it("cameras that is not a list", () => {
    refuse({ type, cameras: { camera: "a" } }, vi.form.unsupported("cameras"));
  });
});

describe("configForm", () => {
  it("gives a label to every schema field and every object field", () => {
    const form = configForm();
    const visit = (items: unknown[]): void => {
      for (const item of items) {
        if (!rec(item)) continue;
        if (typeof item.name === "string")
          expect(
            form.computeLabel({ name: item.name }),
            item.name,
          ).toBeTruthy();
        if (Array.isArray(item.schema)) visit(item.schema);
        const obj = rec(item.selector) ? item.selector.object : undefined;
        if (!rec(obj) || !rec(obj.fields)) continue;
        for (const [key, field] of Object.entries(obj.fields))
          expect(rec(field) && field.label, key).toBeTruthy();
      }
    };
    visit(form.schema);
  });
});
