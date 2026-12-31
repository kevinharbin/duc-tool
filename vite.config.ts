// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteSingleFile } from "vite-plugin-singlefile";
import { cableBundlePlugin } from "./vite.cable-plugin.ts";

/** The commit, for the About box and the reports. Empty outside a git checkout. */
function buildId(): string {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return git("rev-parse", "HEAD").slice(0, 7) + (git("status", "--porcelain", "--untracked-files=no") ? " with local changes" : "");
  } catch {
    return "";
  }
}

export default defineConfig({
  base: "./",
  define: { __BUILD__: JSON.stringify(buildId()) },
  plugins: [cableBundlePlugin({ stripUrls: true }), svelte(), viteSingleFile()],
  build: {
    outDir: "dist",
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    modulePreload: false,
    reportCompressedSize: false,
  },
});
