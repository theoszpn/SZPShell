// Everything the user causes to be written to one terminal goes through here, one step at a time, so
// that nothing overtakes anything else: keys, pastes, box submits, Ctrl+C, the next line of a cmd
// text. A step that writes in two goes returns a promise, and the next one waits for it. The queue
// can also be held (Git Bash just after a resize).

export type InputStep = () => void | Promise<unknown>;

export class InputQueue {
  private waiting: InputStep[] = [];
  private held = false;
  private busy = false;

  /** Runs at once when nothing is in the way: typing gains no delay. */
  push(step: InputStep): void {
    this.waiting.push(step);
    this.drain();
  }

  /** For input older than all that waits (keys kept back before they were queued here). */
  first(step: InputStep): void {
    this.waiting.unshift(step);
    this.drain();
  }

  /** Nothing new starts until `release`. */
  hold(): void {
    this.held = true;
  }

  release(): void {
    this.held = false;
    this.drain();
  }

  private drain(): void {
    while (!this.held && !this.busy && this.waiting.length > 0) {
      const step = this.waiting.shift()!;
      // Set while the step runs too: what it queues itself comes after it.
      this.busy = true;
      let result: void | Promise<unknown> = undefined;
      try {
        result = step();
      } catch (error) {
        console.error("input:", error);
      }
      if (result) {
        void result
          .catch((error: unknown) => console.error("input:", error))
          .then(() => {
            this.busy = false;
            this.drain();
          });
        return;
      }
      this.busy = false;
    }
  }
}
