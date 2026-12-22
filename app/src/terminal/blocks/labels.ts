import type { Block } from "@szpshell/core/types";
import { t } from "../../i18n";
import { duration } from "../../lib/format";

export function statusLabel(block: Block): string {
  const state = t(`blocks.state.${block.state}`);
  return block.state === "failed" && block.exitCode !== null ? t("blocks.state.code", { state, code: block.exitCode }) : state;
}

/** Shown at the right of the command line: the exit code of a failure, and the time it took. */
export function timeLabel(block: Block): string {
  if (block.end === null) return "";
  const time = block.end - block.start < 1000 ? "" : duration(block.end - block.start);
  const code = block.state === "failed" && block.exitCode !== null ? t("blocks.exit", { code: block.exitCode }) : "";
  return [code, time].filter(Boolean).join(" · ");
}
