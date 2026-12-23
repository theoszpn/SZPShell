// When the computer must not sleep (SPEC 8.7): a night session that is not over yet. Waiting for an
// answer or for the usage limit counts, since it goes on afterwards.
import type { ClaudeSession, ClaudeState } from "@szpshell/core/types";

const AWAKE: readonly ClaudeState[] = ["starting", "working", "needs-you", "waiting-limit"];

export const wantsAwake = (sessions: ClaudeSession[]): boolean => sessions.some((s) => s.night && s.endedAt === null && AWAKE.includes(s.state.value));
