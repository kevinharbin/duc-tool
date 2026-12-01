// SPDX-License-Identifier: GPL-3.0-only
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteSingleFile } from "vite-plugin-singlefile";
import { cableBundlePlugin } from "./vite.cable-plugin.ts";

export default defineConfig({
  base: "./",
  plugins: [cableBundlePlugin({ stripUrls: true }), svelte(), viteSingleFile()],
  build: {
    outDir: "dist",
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    modulePreload: false,
    reportCompressedSize: false,
  },
});
