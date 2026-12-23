// The system this process runs on. What differs is decided in core/src/os.ts.
import { osFromPlatform, type Os } from "@szpshell/core/os";

export const OS: Os = osFromPlatform(process.platform);
export const MAC = OS === "macos";
