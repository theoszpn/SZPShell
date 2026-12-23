// Whether the bridge to Claude Code is on, as the settings say. Kept apart from the settings store so
// that the sentences stay pure; state/claude.ts keeps it up to date.
export const bridge = { on: true };

/** A session "starting" with the bridge off will never be heard from: it must not read as starting. */
export const isSilent = (state: string): boolean => state === "starting" && !bridge.on;
