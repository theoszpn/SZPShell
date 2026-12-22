// What lies over a terminal for its blocks: the sticky command line, the actions of the block under the
// pointer or chosen with the keyboard, and the explanation of failures. It is positioned on xterm's rows
// and renders only when something visible actually moved.
import type { Block, ErrorExplanation, TerminalInfo } from "@szpshell/core/types";
import { useEffect, useRef, useState } from "react";
import { cx } from "../components/cx";
import { BlockToolbar } from "./BlockToolbar";
import { statusLabel, timeLabel } from "./blocks/labels";
import type { TerminalController } from "./controller";
import { ErrorNote } from "./ErrorNote";
import marks from "./blocks/decorations.module.css";
import styles from "./BlockLayer.module.css";

interface Layout {
  top: number;
  row: number;
  /** The block whose command line has scrolled off the top. */
  sticky: Block | null;
  /** Distance from the layer's right edge to the terminal's text area (scrollbar and spare columns). */
  right: number;
  shown: { block: Block; row: number; rows: number } | null;
  selected: boolean;
  /** The actions would cover the chip or label of the line just above or below: they move left of it. */
  crowded: boolean;
  /** Failed blocks with an explanation whose command line is on screen. */
  notes: Array<{ block: Block; row: number; bare: boolean; explanation: ErrorExplanation }>;
}

/** Columns the "Why?" chip and its exit label cover. */
const GROUP_CELLS = 22;

const EMPTY: Layout = { top: 0, row: 0, right: 0, sticky: null, shown: null, selected: false, crowded: false, notes: [] };

function measure(terminal: TerminalController, root: HTMLElement, hover: number | null): Layout {
  const keeper = terminal.blocks;
  const { term } = terminal;
  const screen = term.element?.querySelector(".xterm-screen");
  const buffer = term.buffer.active;
  if (!keeper || !screen || buffer.type !== "normal") return EMPTY;
  const rect = screen.getBoundingClientRect();
  const row = rect.height / term.rows;
  const top = rect.top - root.getBoundingClientRect().top;
  const first = buffer.viewportY;
  const cursor = buffer.baseY + buffer.cursorY;
  const blocks = keeper.blocks();
  const endOf = (b: Block) => b.endLine ?? cursor + 1;
  const sticky = blocks.find((b) => b.line < first && endOf(b) > first) ?? null;

  const hovered = hover === null ? null : Math.floor((hover - rect.top) / row) + first;
  const chosen =
    (hovered === null ? undefined : blocks.find((b) => b.line <= hovered && hovered < endOf(b))) ?? blocks.find((b) => b.id === terminal.selected);
  let shown: Layout["shown"] = null;
  if (chosen) {
    const from = Math.max(0, chosen.line - first);
    const to = Math.min(term.rows, endOf(chosen) - first);
    if (to > from) shown = { block: chosen, row: from, rows: to - from };
  }

  const notes: Layout["notes"] = [];
  for (const block of blocks) {
    const explanation = keeper.errors.get(block.id);
    // The chip belongs to the command line, never to a line of output.
    const at = block.line - first;
    if (!explanation || at < 0 || at >= term.rows) continue;
    const used = buffer.getLine(block.line)?.translateToString(true).length ?? 0;
    notes.push({ block, row: at, bare: used > term.cols - GROUP_CELLS, explanation });
  }
  const right = root.getBoundingClientRect().right - rect.right;
  const crowded = shown !== null && blocks.some((b) => b.id !== shown.block.id && Math.abs(b.line - first - shown.row) === 1 && (timeLabel(b) !== "" || keeper.errors.has(b.id)));
  return { top, row, right, sticky, shown, selected: chosen !== undefined && chosen.id === terminal.selected, crowded, notes };
}

const signature = (l: Layout) =>
  JSON.stringify([l.top, l.row, l.right, l.crowded, l.sticky?.id, l.sticky?.state, l.shown?.block.id, l.shown?.block.state, l.shown?.row, l.shown?.rows, l.selected, l.notes.map((n) => [n.block.id, n.row, n.bare])]);

export function BlockLayer({ terminal, info }: { terminal: TerminalController; info: TerminalInfo }) {
  const root = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>(EMPTY);
  const hover = useRef<number | null>(null);
  const key = useRef("");
  const actionsAsked = useRef(terminal.actionsAsked);
  const [wanted, setWanted] = useState(terminal.actionsAsked);

  // Focus moves only once the actions are on screen: a frame may pass before they are drawn.
  useEffect(() => {
    if (wanted === actionsAsked.current) return;
    const button = root.current!.querySelector<HTMLElement>("[role=toolbar] button");
    if (!button) return;
    actionsAsked.current = wanted;
    button.focus();
  }, [wanted, layout]);

  useEffect(() => {
    const element = root.current!;
    const update = () => {
      const next = measure(terminal, element, hover.current);
      // The prompt decides which actions are possible: it is part of what is shown.
      const sign = signature(next) + offersSign(info.id, terminal, next);
      if (sign !== key.current) {
        key.current = sign;
        setLayout(next);
      }
      if (next.shown) setWanted(terminal.actionsAsked);
    };
    const body = element.parentElement!;
    const move = (event: PointerEvent) => {
      hover.current = event.clientY;
      update();
    };
    const leave = () => {
      hover.current = null;
      update();
    };
    body.addEventListener("pointermove", move);
    body.addEventListener("pointerleave", leave);
    const off = terminal.onView(update);
    update();
    return () => {
      body.removeEventListener("pointermove", move);
      body.removeEventListener("pointerleave", leave);
      off();
    };
  }, [terminal, info.id, info.state]);

  const { top, row, right, sticky, shown, notes } = layout;
  const at = (line: number) => ({ top: top + line * row });
  // The toolbar joins the sticky strip when it is about the same block.
  const inSticky = shown !== null && sticky?.id === shown.block.id;
  const note = (block: Block) => {
    const explanation = terminal.blocks?.errors.get(block.id);
    return explanation ? <ErrorNote terminal={terminal} explanation={explanation} bare={notes.find((n) => n.block.id === block.id)?.bare ?? false} /> : null;
  };

  // One right-aligned group per command line: the chip, then the exit label, which the actions replace
  // while the block is under the pointer or chosen.
  const lines = notes.filter((n) => n.block.id !== sticky?.id).map((n) => ({ block: n.block, row: n.row }));
  if (shown && !inSticky && !lines.some((l) => l.block.id === shown.block.id)) lines.push({ block: shown.block, row: shown.row });

  return (
    <div
      ref={root}
      className={styles.layer}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !(event.target as Element).closest("[role=toolbar]")) return;
        terminal.select(null);
        terminal.focus();
      }}
    >
      {layout.selected && shown && <div className={styles.selected} style={{ ...at(shown.row), height: shown.rows * row }} data-testid="block-selected" />}
      {sticky && (
        <div className={styles.sticky} data-testid="sticky-command" data-state={sticky.state}>
          <span className={styles.status} role="img" aria-label={statusLabel(sticky)} title={statusLabel(sticky)}>
            <span className={cx(marks.mark, marks[sticky.state], styles.mark)} />
          </span>
          <button type="button" className={styles.command} title={sticky.command} onClick={() => terminal.term.scrollToLine(sticky.line)}>
            {sticky.command.replace(/\n/g, " ⏎ ")}
          </button>
          {note(sticky)}
          {inSticky ? <BlockToolbar terminal={terminal} info={info} block={sticky} /> : <Meta block={sticky} />}
        </div>
      )}
      {lines.map((line) => (
        <div key={line.block.id} className={cx(styles.bar, shown?.block.id === line.block.id && styles.open, shown?.block.id === line.block.id && layout.crowded && styles.aside)} style={{ ...at(line.row), right }}>
          {note(line.block)}
          {shown?.block.id === line.block.id ? <BlockToolbar terminal={terminal} info={info} block={line.block} /> : <Meta block={line.block} />}
        </div>
      ))}
    </div>
  );
}

function Meta({ block }: { block: Block }) {
  const label = timeLabel(block);
  return label ? <span className={cx(styles.meta, block.state === "failed" && styles.bad)}>{label}</span> : null;
}

/** What can change what the toolbar offers without moving anything. */
function offersSign(id: string, terminal: TerminalController, layout: Layout): string {
  const block = layout.shown?.block;
  return block ? `${id}:${terminal.box?.active() ?? false}:${terminal.foldRefusal(block.id)}:${terminal.blocks?.isFolded(block.id)}` : "";
}
