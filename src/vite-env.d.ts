// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="vite/client" />

declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component;
  export default component;
}

declare module "virtual:duc-cables" {
  const value: {
    files: { family: string; generated?: string; rows: import("./library/types.ts").CableRow[] }[];
    checks: string;
  };
  export default value;
}
