// SPDX-License-Identifier: GPL-3.0-only
import { defineConfig } from "vitest/config";
import { cableBundlePlugin } from "./vite.cable-plugin.ts";

export default defineConfig({
  plugins: [cableBundlePlugin({ stripUrls: false })],
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
