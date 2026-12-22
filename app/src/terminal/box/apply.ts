import type { Context, Suggestion } from "../../lib/suggest";
import { replaceRange } from "./edit";

/** Puts the chosen suggestion in place of the word, as one undoable edit. */
export function applySuggestion(field: HTMLTextAreaElement, context: Context, suggestion: Suggestion, changed: (value: string) => void): void {
  // A saved command replaces the whole line.
  const start = context.kind === "command" ? 0 : context.start;
  const end = context.kind === "command" ? field.value.length : context.start + context.word.length;
  replaceRange(field, start, end, suggestion.value, changed);
  const part = /<[^<>]+>/.exec(suggestion.value);
  const at = part ? start + part.index : start + suggestion.value.length;
  field.setSelectionRange(at, part ? at + part[0].length : at);
}
