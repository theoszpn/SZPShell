// A terminal screen that resembles Claude Code: a scrolling transcript and a footer redrawn below
// it (dialog, input line, status line). No alternate screen, so the transcript stays in scrollback.
const ESC = "\x1b";
const colour = (code, text) => `${ESC}[${code}m${text}${ESC}[0m`;
export const dim = (text) => colour("2", text);
export const red = (text) => colour("31", text);
export const green = (text) => colour("32", text);
export const bold = (text) => colour("1", text);

export class Screen {
  constructor(out = process.stdout) {
    this.out = out;
    this.footer = 0;
    this.input = "";
    this.status = "";
    this.activity = "";
    this.dialog = null;
  }

  get width() {
    return Math.max(20, (this.out.columns || 100) - 1);
  }

  /** Footer lines are cut to the width, so that moving back over them stays exact. */
  fit(text) {
    const plain = text.replace(/\x1b\[[0-9;]*m/g, "");
    return plain.length <= this.width ? text : `${plain.slice(0, this.width - 1)}…`;
  }

  clearFooter() {
    if (this.footer === 0) return "";
    const up = this.footer > 1 ? `${ESC}[${this.footer - 1}A` : "";
    this.footer = 0;
    return `\r${up}${ESC}[0J`;
  }

  footerText() {
    const lines = [];
    if (this.dialog) lines.push(...this.dialog);
    else if (this.activity) lines.push(dim(this.activity));
    lines.push(dim("─".repeat(Math.min(this.width, 80))));
    const shown = this.input.replaceAll("\n", " ⏎ ");
    lines.push(`❯ ${shown.slice(-(this.width - 4))}`);
    if (this.status) lines.push(...this.status.split("\n").slice(0, 3));
    else lines.push("");
    this.footer = lines.length;
    return lines.map((line) => this.fit(line)).join("\r\n");
  }

  draw() {
    this.out.write(this.clearFooter() + this.footerText());
  }

  /** Adds lines to the transcript, above the footer. */
  print(text = "") {
    const body = String(text).replaceAll("\r", "").split("\n").join("\r\n");
    this.out.write(`${this.clearFooter()}${body}\r\n${this.footerText()}`);
  }

  setStatus(status) {
    this.status = status.replace(/\r/g, "").replace(/\n+$/, "");
    this.draw();
  }

  setActivity(activity) {
    this.activity = activity;
    this.draw();
  }

  setDialog(lines) {
    this.dialog = lines;
    this.draw();
  }

  setInput(input) {
    this.input = input;
    this.draw();
  }
}

/** Splits what the terminal sends into keys: enter, escape, ctrl-c, backspace, text. */
export function keysOf(chunk) {
  const keys = [];
  let rest = chunk;
  while (rest.length > 0) {
    const paste = /^\x1b\[200~([\s\S]*?)\x1b\[201~/.exec(rest);
    if (paste) {
      keys.push({ name: "text", text: paste[1].replace(/\r\n?/g, "\n") });
      rest = rest.slice(paste[0].length);
      continue;
    }
    // Alt+Enter or Shift+Enter as sent by terminals: a new line in the input.
    if (rest.startsWith("\x1b\r")) {
      keys.push({ name: "text", text: "\n" });
      rest = rest.slice(2);
      continue;
    }
    // Arrows, function keys, focus reports and answers to queries: ignored.
    const sequence = /^\x1b(?:\[[0-9;?<>=]*[ -/]*[@-~]|O.|\][^\x07\x1b]*(?:\x07|\x1b\\))/.exec(rest);
    if (sequence) {
      rest = rest.slice(sequence[0].length);
      continue;
    }
    const first = rest[0];
    if (first === "\r") keys.push({ name: "enter" });
    else if (first === "\x1b") keys.push({ name: "escape" });
    else if (first === "\x03") keys.push({ name: "ctrl-c" });
    else if (first === "\x7f" || first === "\b") keys.push({ name: "backspace" });
    else if (first === "\n") keys.push({ name: "text", text: "\n" });
    else if (first >= " ") {
      const run = /^[^\x00-\x1f\x7f]+/.exec(rest)[0];
      keys.push({ name: "text", text: run });
      rest = rest.slice(run.length);
      continue;
    }
    rest = rest.slice(1);
  }
  return keys;
}
