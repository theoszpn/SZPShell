import type { Os } from "../../os";
import type { ErrorExplanation, ShellFamily } from "../../types";
import { ERROR_RULES, type ErrorContext } from "./rules";

export { ERROR_RULES } from "./rules";
export type { ErrorContext, ErrorRule } from "./rules";

/** Removes escape sequences so rules read plain text. */
function plain(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "").replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

/** A value taken from output is only inserted when it is a plain name. */
const SAFE_VALUE = /^[A-Za-z0-9._@/-]{1,80}$/;

/** The likely explanation of a failed command, or null. Never runs anything. */
export function explainError(input: { output: string; command: string; exitCode: number | null; shell: ShellFamily; os?: Os }): ErrorExplanation | null {
  const context: ErrorContext = { ...input, output: plain(input.output).slice(-12000) };
  if (context.exitCode === 0) return null;
  for (const rule of ERROR_RULES) {
    if (rule.os && rule.os !== input.os) continue;
    const match = rule.test.exec(context.output);
    if (!match) continue;
    if (rule.command && !rule.command.test(context.command)) continue;
    const said = input.os === "macos" ? { ...rule, ...rule.mac } : rule;
    const explanation: ErrorExplanation = { rule: rule.id, what: said.what, fix: said.fix };
    if (rule.risk) explanation.risk = rule.risk;
    const template = typeof said.insert === "string" ? said.insert : said.insert?.[context.shell];
    if (template !== undefined) {
      let ok = true;
      let text = template.replace(/\$(\d)/g, (_all, n: string) => {
        // A rule with alternatives captures in one group or another: take the first that matched.
        const value = match[Number(n)] ?? match.slice(1).find((g) => g !== undefined) ?? "";
        // The python rule names top-level modules: "a.b" installs "a".
        const first = value.split(".")[0] ?? "";
        if (!SAFE_VALUE.test(first)) ok = false;
        return first;
      });
      text = text.replace("{command}", context.command.split(/\r?\n/)[0] ?? "");
      if (ok && text.trim() !== "") explanation.insert = text;
    }
    return explanation;
  }
  return null;
}
