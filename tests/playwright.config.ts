import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["./helpers/secure-playwright-reporter.ts"]],
  outputDir: join(tmpdir(), "keyhort-playwright-results", String(process.pid)),
  use: {
    browserName: "chromium",
    headless: true,
    screenshot: "off",
    trace: "off",
    video: "off",
    launchOptions: {
      executablePath: chromiumExecutable(),
    },
  },
});

function chromiumExecutable(): string | undefined {
  const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (configured) return configured;
  for (const candidate of [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (!existsSync(cache)) return undefined;
  const installations = readdirSync(cache)
    .filter(
      (name) => name.startsWith("chromium-") && !name.includes("headless"),
    )
    .sort()
    .reverse();
  for (const installation of installations) {
    for (const relative of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
      const candidate = join(cache, installation, relative);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}
