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
  shown: { block: Block; row: number; rows: number } | null;
  selected: boolean;
  notes: Array<{ id: string; row: number; wide: boolean; bare: boolean; explanation: ErrorExplanation }>;
}

/** Columns a "Why?" chip covers. */
const CHIP_CELLS = 14;

const EMPTY: Layout = { top: 0, row: 0, sticky: null, shown: null, selected: false, notes: [] };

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
  const last = blocks.at(-1);
  for (const block of blocks) {
    const explanation = keeper.errors.get(block.id);
    if (!explanation || block.endLine === null || keeper.isFolded(block.id)) continue;
    // Under the latest block there is only the prompt, so the line has room; higher up it shrinks to a
    // chip at the end of the output, to leave the next command readable.
    const wide = block === last && block.endLine === cursor;
    let at = block.endLine - first;
    if (wide) at = at + 1 < term.rows ? at + 1 : at;
    else at -= 1;
    // A chip over a long last line shrinks to its icon.
    const used = buffer.getLine(first + at)?.translateToString(true).length ?? 0;
    if (at >= 0 && at < term.rows) notes.push({ id: block.id, row: at, wide, bare: !wide && used > term.cols - CHIP_CELLS, explanation });
  }
  return { top, row, sticky, shown, selected: chosen !== undefined && chosen.id === terminal.selected, notes };
}

const signature = (l: Layout) =>
  JSON.stringify([l.top, l.row, l.sticky?.id, l.sticky?.state, l.shown?.block.id, l.shown?.block.state, l.shown?.row, l.shown?.rows, l.selected, l.notes.map((n) => [n.id, n.row, n.wide, n.bare])]);

export function BlockLayer({ terminal, info }: { terminal: TerminalController; info: TerminalInfo }) {
  const root = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>(EMPTY);
  const hover = useRef<number | null>(null);
  const key = useRef("");
  const actionsAsked = useRef(terminal.actionsAsked);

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
      if (terminal.actionsAsked !== actionsAsked.current && next.shown) {
        actionsAsked.current = terminal.actionsAsked;
        requestAnimationFrame(() => element.querySelector<HTMLElement>("[role=toolbar] button")?.focus());
      }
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

  const { top, row, sticky, shown, notes } = layout;
  const at = (line: number) => ({ top: top + line * row });
  // The toolbar joins the sticky strip when it is about the same block.
  const inSticky = shown !== null && sticky?.id === shown.block.id;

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
      {notes.map((note) =>
        // The actions of a block take the place of the chips they would cover.
        !note.wide && shown && Math.abs(note.row - shown.row) <= 1 ? null : (
          <ErrorNote key={note.id} terminal={terminal} explanation={note.explanation} wide={note.wide} bare={note.bare} style={note.wide ? at(note.row) : { ...at(note.row), height: row }} />
        ),
      )}
      {sticky && (
        <div className={styles.sticky} data-testid="sticky-command" data-state={sticky.state}>
          <span className={styles.status} role="img" aria-label={statusLabel(sticky)} title={statusLabel(sticky)}>
            <span className={cx(marks.mark, marks[sticky.state], styles.mark)} />
          </span>
          <button type="button" className={styles.command} title={sticky.command} onClick={() => terminal.term.scrollToLine(sticky.line)}>
            {sticky.command.replace(/\n/g, " ⏎ ")}
          </button>
          {inSticky && <BlockToolbar terminal={terminal} info={info} block={sticky} />}
        </div>
      )}
      {shown && !inSticky && (
        <div className={styles.bar} style={at(shown.row)}>
          {layout.selected && <span className={styles.name}>{shown.block.command.replace(/\n/g, " ⏎ ")}</span>}
          <span className={cx(styles.meta, shown.block.state === "failed" && styles.bad)}>{timeLabel(shown.block) || statusLabel(shown.block)}</span>
          <BlockToolbar terminal={terminal} info={info} block={shown.block} />
        </div>
      )}
    </div>
  );
}

/** What can change what the toolbar offers without moving anything. */
function offersSign(id: string, terminal: TerminalController, layout: Layout): string {
  const block = layout.shown?.block;
  return block ? `${id}:${terminal.box?.active() ?? false}:${terminal.foldRefusal(block.id)}:${terminal.blocks?.isFolded(block.id)}` : "";
}
