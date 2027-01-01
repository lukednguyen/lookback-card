import { defineConfig } from "@playwright/test";

const BASE_URL = "http://localhost:5180";

export default defineConfig({
  testDir: "e2e",
  workers: 8,
  fullyParallel: true,
  timeout: 90_000,
  reporter: "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 1000 },
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    // Only the tests tagged @webkit: layout and start, nothing that needs a picture.
    { name: "webkit", use: { browserName: "webkit" }, grep: /@webkit/ },
    // Firefox has no phone emulation (isMobile) and its fullscreen uses the real screen: @no-firefox.
    {
      name: "firefox",
      use: { browserName: "firefox" },
      grepInvert: /@no-firefox/,
      // Eight at once slow the page so much that the 3 s idle hide beats the clicks.
      workers: 4,
    },
  ],
  webServer: {
    command: "npm run dev -- --port 5180 --strictPort",
    url: `${BASE_URL}/index.html`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
