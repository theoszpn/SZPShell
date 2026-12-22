// The two xterm decorations of a block: the status mark in the gutter and, at the right of the command
// line when there is room, how long it took.
import type { Block } from "@szpshell/core/types";
import type { IDecoration, IMarker, Terminal } from "@xterm/xterm";
import { statusLabel, timeLabel } from "./labels";
import styles from "./decorations.module.css";

export function decorate(term: Terminal, marker: IMarker, block: Block): IDecoration[] {
  const out: IDecoration[] = [];
  const add = (width: number, anchor: "left" | "right", fill: (element: HTMLElement) => void) => {
    const decoration = term.registerDecoration({ marker, width, anchor });
    if (!decoration) return;
    let filled = false;
    decoration.onRender((element) => {
      if (filled) return;
      filled = true;
      fill(element);
    });
    out.push(decoration);
  };

  add(1, "left", (element) => {
    element.classList.add(styles.gutter!);
    const mark = document.createElement("span");
    mark.className = `${styles.mark} ${styles[block.state]}`;
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", statusLabel(block));
    mark.title = statusLabel(block);
    mark.dataset["testid"] = "block-mark";
    mark.dataset["state"] = block.state;
    element.append(mark);
  });

  const label = timeLabel(block);
  const used = term.buffer.normal.getLine(marker.line)?.translateToString(true).length ?? 0;
  if (label && used + label.length + 2 <= term.cols) {
    add(label.length, "right", (element) => {
      element.classList.add(styles.time!);
      if (block.state === "failed") element.classList.add(styles.timeFailed!);
      element.textContent = label;
    });
  }
  return out;
}
