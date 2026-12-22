// The danger check every command goes through before it is submitted by the app (SPEC 10.1).
import { findDangers } from "@szpshell/core/commands/danger";
import type { TerminalInfo } from "@szpshell/core/types";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { inspectTargets } from "./dangerCheck";

/** Null when the user refused a destructive command; otherwise the caution line to show, if any. */
export async function guard(info: TerminalInfo, text: string): Promise<{ caution: string | null } | null> {
  if (!useSettings.getState().settings.dangerWarnings) return { caution: null };
  const findings = findDangers(text);
  const worst = findings[0];
  if (worst?.level === "destructive") {
    const context = { kind: info.kind, cwd: info.cwd, home: useSettings.getState().info?.home ?? "" };
    // Targets that cannot be looked at are left out: the question is asked all the same.
    const targets = await inspectTargets(findings, context, platform.files).catch(() => []);
    const rules = [...new Set(findings.filter((f) => f.level === "destructive").map((f) => f.rule))];
    return (await useUi.getState().askDanger({ command: text, rules, targets })) ? { caution: null } : null;
  }
  return { caution: worst?.level === "caution" ? t("danger.caution", { what: t(`danger.rule.${worst.rule}`) }) : null };
}
