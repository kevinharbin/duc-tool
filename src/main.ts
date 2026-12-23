// SPDX-License-Identifier: GPL-3.0-only
import "./commands/register-cables.ts";
import "./commands/register-tables.ts";
import App from "./App.svelte";
import { mount } from "svelte";

const target = document.getElementById("app");
if (!target) throw new Error("Missing #app");
mount(App, { target });
