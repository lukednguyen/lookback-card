/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

// Keeps the third-party notices in the bundle; see THIRD_PARTY_NOTICES.md.
const notices = [
  "/*!",
  ` * lookback-card ${version}. Third-party code, see THIRD_PARTY_NOTICES.md:`,
  " * go2rtc www/video-rtc.js: Copyright (c) 2022 Alexey Khit, MIT License.",
  " * Lit: Copyright (c) 2017 Google LLC, BSD-3-Clause License.",
  " * hls.js 1.7.5 (light build): Copyright (c) 2017 Dailymotion, Apache-2.0 License.",
  " * @mdi/js 7.4.47: Apache-2.0 License; icon artwork under the Pictogrammers Free License.",
  " */",
].join("\n");

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
  build: {
    target: "es2022",
    emptyOutDir: true,
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "lookback-card.js",
    },
    rollupOptions: {
      // Output-level: Vite's build.minify keeps whitespace for the es format.
      output: {
        codeSplitting: false,
        banner: notices,
        minify: {
          compress: true,
          mangle: true,
          codegen: { removeWhitespace: true, legalComments: "inline" },
        },
      },
    },
  },
});
