// The one door between the interface and its host: the preload object in Electron, the simulated
// computer in a browser.
import type { PlatformApi } from "@szpshell/core/api";
import { createBrowserPlatform } from "./browser";

declare global {
  interface Window {
    szpshell?: PlatformApi;
  }
}

export const platform: PlatformApi = window.szpshell ?? createBrowserPlatform();
