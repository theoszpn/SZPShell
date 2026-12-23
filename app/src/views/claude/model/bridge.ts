// A session started while the bridge to Claude Code was off is never heard from. That is a fact about the
// session, not about today's setting.
import type { ClaudeSession } from "@szpshell/core/types";

/** It must not read as starting: nothing more will ever be known of it. */
export const isSilent = (session: ClaudeSession): boolean => session.state.value === "starting" && session.source === "limited";
