// Changes to the field made by the app (history, completion, inserted commands) go through the browser's
// editing commands, so that Ctrl+Z undoes them like typing.
export function replaceRange(field: HTMLTextAreaElement, start: number, end: number, text: string, onValue: (value: string) => void): void {
  field.focus();
  field.setSelectionRange(start, end);
  const done = text ? document.execCommand("insertText", false, text) : start === end || document.execCommand("delete");
  if (!done) {
    field.setRangeText(text, start, end, "end");
    onValue(field.value);
  }
}
