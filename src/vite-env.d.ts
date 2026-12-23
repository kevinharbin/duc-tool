// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="vite/client" />

declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component;
  export default component;
}

declare module "*?worker&inline" {
  const WorkerFactory: new () => Worker;
  export default WorkerFactory;
}

declare module "virtual:duc-cables" {
  const value: {
    files: { family: string; generated?: string; rows: import("./library/types.ts").CableRow[] }[];
    /** Ids of the rows that match their vendor sheet. */
    verified: string[];
  };
  export default value;
}
