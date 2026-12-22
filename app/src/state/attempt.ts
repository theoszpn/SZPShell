// A call to the computer may be refused. None is left unhandled: the refusal is said in a quiet line.
import { t } from "../i18n";
import { useUi } from "./ui";

/** The result, or null after saying `message`. */
export function attempt<T>(call: Promise<T>, message = "error.action"): Promise<T | null> {
  return call.catch(() => {
    useUi.getState().fail(t(message));
    return null;
  });
}

/** For calls answering false when they could not do it: both ways of failing say the same thing. */
export function mustSucceed(call: Promise<boolean>, message: string): void {
  void call.then(
    (done) => done || useUi.getState().fail(t(message)),
    () => useUi.getState().fail(t(message)),
  );
}
