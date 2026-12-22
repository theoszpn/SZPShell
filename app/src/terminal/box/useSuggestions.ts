// The list above the box: what it holds and which line is chosen.
import type { ShellFamily } from "@szpshell/core/types";
import { useEffect, useMemo, useState } from "react";
import { contextOf, type Context, type Suggestion } from "../../lib/suggest";
import { suggestionsFor } from "./sources";

export function useSuggestions(input: { draft: string; caret: number; family: ShellFamily; cwd: string | null; off: boolean }) {
  const { draft, caret, family, cwd, off } = input;
  const context = useMemo<Context | null>(() => (off || !draft || caret < 0 ? null : contextOf(draft, Math.min(caret, draft.length), family)), [draft, caret, family, off]);
  const [found, setFound] = useState<{ items: Suggestion[]; context: Context } | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    setChosen(null);
    if (!context) return setFound(null);
    let live = true;
    void suggestionsFor(context, cwd, family, draft.startsWith(":")).then(
      (items) => live && setFound({ items, context }),
      () => live && setFound(null),
    );
    return () => void (live = false);
  }, [context, cwd, family]); // eslint-disable-line

  // An answer for an earlier word is not shown.
  const fresh = context && found && found.context.start === context.start && found.context.kind === context.kind;
  const items = fresh ? found.items : [];
  return {
    items,
    context,
    chosen,
    move: (step: number) => setChosen((now) => (now === null ? (step > 0 ? 0 : items.length - 1) : (now + step + items.length) % items.length)),
    close: () => setFound(null),
  };
}
