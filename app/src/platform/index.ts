// The one door between the interface and its host: the preload object in Electron, the simulated
// computer in a browser.
import type { PlatformApi } from "@szpshell/core/api";
import { showBridgeError } from "./bridgeError";

declare global {
  interface Window {
    szpshell?: PlatformApi;
  }
}

async function find(): Promise<PlatformApi> {
  if (window.szpshell) return window.szpshell;
  // The desktop app without its bridge must say so: it may never show a simulated computer instead.
  if (window.location.protocol === "app:") {
    showBridgeError();
    // Never settles: nothing of the interface starts over the message.
    return new Promise<never>(() => {});
  }
  // Loaded only in a browser, so that the simulation is not part of what the desktop runs.
  return (await import("./browser")).createBrowserPlatform();
}

export const platform: PlatformApi = await find();
