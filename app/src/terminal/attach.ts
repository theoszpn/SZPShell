// Asking for the screen of a running terminal until the host answers. The desktop can announce a
// terminal a moment before it accepts requests for it (seen with Claude Code sessions); giving up at
// the first refusal left that terminal blank for good. Nothing is lost by asking again: the host keeps
// the output of a terminal no window is attached to.

/** Waits between two tries, in milliseconds: a few seconds in all. */
const DELAYS = [30, 60, 120, 250, 500, 1000, 2000, 4000];

export async function attachWhenReady<T>(attach: () => Promise<T | null>, abandoned: () => boolean): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    const answer = await attach().catch(() => null);
    const delay = DELAYS[attempt];
    if (answer !== null || delay === undefined || abandoned()) return answer;
    await new Promise((done) => setTimeout(done, delay));
  }
}
