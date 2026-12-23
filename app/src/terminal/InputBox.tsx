// The text field of improved mode. It is shown only when the shell is known to wait for a command;
// whenever that is not certain, keys go straight to the terminal (SPEC 6.3).
import { commandFamily, isMac } from "../lib/os";
import type { ShellFamily, TerminalInfo } from "@szpshell/core/types";
import { CornerDownLeft, Square, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton } from "../components/Button";
import { t } from "../i18n";
import { duration } from "../lib/format";
import { cleanPaste, lineCount } from "../lib/sanitize";
import { useNow } from "../lib/useNow";
import { platform } from "../platform";
import { clearTyping, useBox, useTerminals } from "../state/terminals";
import { useUi } from "../state/ui";
import { guard } from "./box/guard";
import { replaceRange } from "./box/edit";
import { highlight } from "./box/highlight";
import { applySuggestion } from "./box/apply";
import { SuggestList } from "./box/SuggestList";
import { useSuggestions } from "./box/useSuggestions";
import { completionOf, mergeHistory, newer, older, onFirstLine, onLastLine, startWalk, type HistoryWalk, type Step } from "./box/history";
import { HistorySearch } from "./box/HistorySearch";
import { remember, useHistoryVersion } from "./box/historyStore";
import { findParts, nextPart } from "./box/parts";
import type { TerminalController } from "./controller";
import styles from "./InputBox.module.css";

/** If no new prompt is announced after a submit, the box comes back anyway. */
const SENT_TIMEOUT = 1500;

export function InputSlot({ info, terminal, active }: { info: TerminalInfo; terminal: TerminalController; active: boolean }) {
  const box = useBox(info.id);
  const prompt = useTerminals((s) => s.prompts[info.id] ?? 0);
  const sent = box.sentAt === prompt;
  const shown = info.state === "prompt" && info.exactInput && !box.held && !sent;
  const running = info.state === "running" && info.runningSince !== null;
  const held = box.held && info.state === "prompt";

  useEffect(() => {
    if (!held) return;
    let live = true;
    void terminal.emptyLine().then((empty) => {
      if (!live || !empty) return;
      clearTyping(info.id);
      useTerminals.getState().box(info.id, { held: false });
    });
    return () => void (live = false);
  }, [held, prompt, terminal, info.id]);

  return (
    <div className={styles.slot} data-testid="input-slot">
      {box.caution && (
        <p className={styles.caution} data-testid="caution" role="status">
          <TriangleAlert aria-hidden />
          <span title={box.caution}>{box.caution}</span>
          <IconButton size="s" label={t("action.dismiss")} onClick={() => useTerminals.getState().box(info.id, { caution: null })}>
            <X />
          </IconButton>
        </p>
      )}
      {shown ? (
        <InputBox info={info} terminal={terminal} active={active} />
      ) : running ? (
        <RunningLine terminal={terminal} since={info.runningSince!} />
      ) : info.state === "prompt" ? (
        <p className={styles.note}>{t("box.direct")}</p>
      ) : null}
    </div>
  );
}

function RunningLine({ terminal, since }: { terminal: TerminalController; since: number }) {
  const now = useNow(true);
  return (
    <div className={styles.running} data-testid="running-line">
      <span className={styles.pulse} aria-hidden />
      <span className={styles.elapsed}>{t("box.running", { time: duration(now - since) })}</span>
      <Button size="s" variant="ghost" icon={<Square />} data-testid="stop" onClick={() => terminal.interrupt()}>
        {t("box.stop")}
      </Button>
    </div>
  );
}

function InputBox({ info, terminal, active }: { info: TerminalInfo; terminal: TerminalController; active: boolean }) {
  const box = useBox(info.id);
  const patch = useTerminals((s) => s.box);
  const field = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLPreElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const walk = useRef<HistoryWalk | null>(null);
  const [entries, setEntries] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  /** The draft for which Escape put the grey text away. */
  const [dismissed, setDismissed] = useState<string | null>(null);
  const version = useHistoryVersion((s) => s.version);
  const family: ShellFamily = commandFamily(info.kind);
  const singleLine = family === "cmd";
  const draft = box.draft;
  const segments = useMemo(() => highlight(draft, family), [draft, family]);
  const completion = caretAtEnd && dismissed !== draft && !walk.current ? completionOf(draft, entries) : "";
  const [caret, setCaret] = useState(draft.length);
  const suggest = useSuggestions({ draft, caret, family, cwd: info.cwd, off: walk.current !== null || dismissed === draft || box.refused });

  const setDraft = (value: string) => patch(info.id, { draft: value, caution: null });

  // This folder's history first. Read again when a command was added.
  useEffect(() => {
    let live = true;
    void Promise.all([info.cwd ? platform.state.history(info.cwd, 200) : [], platform.state.history(null, 500)]).then(
      ([here, all]) => live && setEntries(mergeHistory(here, all)),
      () => {},
    );
    return () => void (live = false);
  }, [info.cwd, version]);

  /** Puts `text` in place of everything, as one undoable edit. */
  const replace = (text: string) => {
    const element = field.current!;
    replaceRange(element, 0, element.value.length, singleLine ? oneLine(text) : text, setDraft);
  };

  const insert = (text: string) => {
    const element = field.current!;
    const value = singleLine ? oneLine(text) : text;
    const at = element.selectionStart;
    replaceRange(element, at, element.selectionEnd, value, setDraft);
    const part = findParts(value)[0];
    if (part) element.setSelectionRange(at + part.start, at + part.end);
  };

  const show = (step: Step | null) => {
    if (!step) return false;
    replace(step.value);
    // Set after the edit: typing resets the walk.
    walk.current = step.walk;
    const element = field.current!;
    element.setSelectionRange(element.value.length, element.value.length);
    return true;
  };

  const historyUp = () => {
    field.current!.focus();
    show(older(walk.current ?? startWalk(entries, field.current!.value)));
  };

  const submit = async () => {
    const element = field.current;
    if (!element || busy.current || box.refused) return;
    const text = element.value;
    busy.current = true;
    try {
      const verdict = await guard(info, text);
      if (!verdict) return field.current?.focus();
      const { caution } = verdict;
      // The question took a while: the shell must still be waiting.
      if (useTerminals.getState().infos[info.id]?.state !== "prompt") return;
      // Whatever is typed next is for the program about to run.
      if (text.trim()) terminal.term.focus();
      const at = useTerminals.getState().prompts[info.id] ?? 0;
      if (!(await terminal.submit(text))) {
        patch(info.id, { refused: true, draft: text });
        return terminal.term.focus();
      }
      clearTyping(info.id);
      walk.current = null;
      if (!text.trim()) return patch(info.id, { draft: "", caution: null });
      patch(info.id, { draft: "", sentAt: at, caution });
      remember(text, info.cwd);
      setTimeout(() => {
        if (useTerminals.getState().boxes[info.id]?.sentAt === at) patch(info.id, { sentAt: null });
      }, SENT_TIMEOUT);
    } finally {
      busy.current = false;
    }
  };

  // The terminal forwards typing here. Refreshed on every render, read at key time.
  useLayoutEffect(() => {
    terminal.box = {
      active: () => !box.refused,
      focus: () => field.current?.focus(),
      submit: () => void submit(),
      newline: () => {
        if (singleLine) return;
        field.current?.focus();
        insert("\n");
      },
      insert: (text) => insert(text),
      replace: (text) => {
        replace(text);
        const part = findParts(field.current!.value)[0];
        if (part) field.current!.setSelectionRange(part.start, part.end);
      },
      run: (text) => {
        replace(text);
        void submit();
      },
      historyUp,
      searchHistory: () => setSearching(true),
    };
  });

  // Takes the keyboard when it appears in the active pane; hands it back to the terminal when it goes.
  useLayoutEffect(() => {
    const pane = root.current?.closest("[data-pane-id]");
    const focused = document.activeElement;
    const ui = useUi.getState();
    if (active && !ui.question && !ui.danger && (focused === document.body || pane?.contains(focused))) field.current?.focus();
    return () => {
      terminal.box = null;
      terminal.setOverlap(0);
      if (document.activeElement === field.current) terminal.term.focus();
    };
  }, [terminal]); // eslint-disable-line

  // A command so quick that the box never left the screen must still hand it the keyboard back.
  const prompt = useTerminals((s) => s.prompts[info.id] ?? 0);
  useEffect(() => {
    const pane = root.current?.closest("[data-pane-id]");
    const ui = useUi.getState();
    if (active && !ui.question && !ui.danger && pane?.contains(document.activeElement) && document.activeElement?.closest("[data-testid=terminal-screen]")) field.current?.focus();
  }, [prompt]); // eslint-disable-line

  // The field grows with its lines; the growth covers the terminal instead of resizing it.
  useLayoutEffect(() => {
    const element = field.current!;
    element.style.height = "0";
    element.style.height = `${element.scrollHeight}px`;
    terminal.setOverlap(Math.max(0, element.offsetHeight - lineHeight(element)));
    if (layer.current) layer.current.scrollTop = element.scrollTop;
  }, [draft, terminal]);

  useEffect(() => {
    if (box.refused) terminal.term.focus();
  }, [box.refused, terminal]);

  const accept = (index: number) => {
    const found = suggest.items[index];
    if (found && suggest.context) applySuggestion(field.current!, suggest.context, found, setDraft);
    suggest.close();
    field.current!.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    // The list takes the arrows, Tab and Escape while it is open; Enter still runs what is written.
    if (suggest.items.length && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      const atEnd = event.currentTarget.selectionStart === event.currentTarget.value.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        return suggest.move(event.key === "ArrowDown" ? 1 : -1);
      }
      // The grey text wins unless a line of the list was chosen with the arrows.
      const listed = suggest.chosen !== null || !completion;
      if ((event.key === "Tab" && listed) || (event.key === "ArrowRight" && atEnd && listed)) {
        event.preventDefault();
        return accept(suggest.chosen ?? 0);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        return setDismissed(event.currentTarget.value);
      }
    }
    const element = event.currentTarget;
    const bare = !event.ctrlKey && !event.altKey && !event.metaKey;
    const { selectionStart: start, selectionEnd: end, value } = element;
    const collapsed = start === end;
    if (event.key === "Enter" && bare) {
      if (event.shiftKey && !singleLine) return;
      event.preventDefault();
      if (!event.shiftKey) void submit();
    } else if (event.key === "ArrowUp" && bare && !event.shiftKey && collapsed && onFirstLine(value, start)) {
      event.preventDefault();
      historyUp();
    } else if (event.key === "ArrowDown" && bare && !event.shiftKey && collapsed && walk.current && onLastLine(value, start)) {
      event.preventDefault();
      show(newer(walk.current));
    } else if (event.key.toLowerCase() === "r" && event.ctrlKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      setSearching(true);
    } else if (event.key === "Tab" && bare && !event.shiftKey && (completion || findParts(value).length)) {
      event.preventDefault();
      if (completion) insert(completion);
      else {
        const part = nextPart(value, end)!;
        element.setSelectionRange(part.start, part.end);
      }
    } else if (event.key === "ArrowRight" && bare && !event.shiftKey && completion && collapsed && end === value.length) {
      event.preventDefault();
      insert(completion);
    } else if (event.key === "Escape" && completion) {
      event.preventDefault();
      setDismissed(value);
    } else if (event.key.toLowerCase() === "c" && event.ctrlKey && !event.shiftKey && !event.altKey && collapsed) {
      event.preventDefault();
      // With nothing selected here: copy what is selected in the terminal, else abandon the line.
      // On a Mac, Control+C only abandons: copying is Command+C.
      if (!isMac() && terminal.term.hasSelection()) terminal.copySelection();
      else replace("");
    } else if (isMac() && event.key.toLowerCase() === "c" && event.metaKey && collapsed && terminal.term.hasSelection()) {
      event.preventDefault();
      terminal.copySelection();
    }
  };

  const pasted = async (text: string) => {
    if (singleLine && text.includes("\n")) {
      const lines = text.replace(/\n+$/, "");
      if (lines.includes("\n")) {
        const yes = await useUi.getState().ask({ title: t("confirm.paste.title", { count: lineCount(lines) }), body: t("confirm.paste.cmd"), action: t("action.paste") });
        if (!yes) return field.current?.focus();
      }
    }
    field.current?.focus();
    insert(text.replace(/\n+$/, ""));
  };

  return (
    <div ref={root} className={styles.anchor}>
      {searching && (
        <HistorySearch
          entries={entries}
          initial={draft.includes("\n") ? "" : draft}
          onClose={() => {
            setSearching(false);
            field.current?.focus();
          }}
          onPick={(text) => {
            setSearching(false);
            replace(text);
          }}
        />
      )}
      {suggest.items.length > 0 && <SuggestList items={suggest.items} chosen={suggest.chosen} onPick={accept} />}
      <div className={styles.box}>
        {box.refused && (
          <p className={styles.refused} role="status">
            {t("box.refused")}
          </p>
        )}
        <div className={styles.row}>
          <div className={styles.editor}>
            {/* The colours, under a field whose own text is transparent. Same font, same wrapping. */}
            <pre ref={layer} className={styles.layer} aria-hidden data-testid="box-colours">
              {segments.map((s, i) => (
                <span key={i} className={styles[s.kind]}>
                  {s.text}
                </span>
              ))}
              {completion && <span className={styles.ghost}>{completion}</span>}
              {"​"}
            </pre>
            <textarea
              ref={field}
              className={styles.field}
              data-testid="input-box"
              rows={1}
              value={draft}
              aria-label={t("box.field")}
              placeholder={t("box.placeholder")}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => {
                walk.current = null;
                terminal.select(null);
                setCaretAtEnd(event.target.selectionStart === event.target.value.length);
                setCaret(event.target.selectionStart);
                setDraft(event.target.value);
              }}
              onSelect={(event) => {
                const element = event.currentTarget;
                setCaretAtEnd(element.selectionStart === element.value.length);
                // A selection (a <part> to fill) asks for nothing.
                setCaret(element.selectionStart === element.selectionEnd ? element.selectionStart : -1);
              }}
              onScroll={(event) => layer.current && (layer.current.scrollTop = event.currentTarget.scrollTop)}
              onKeyDown={onKeyDown}
              onPaste={(event) => {
                // Same rule as in the terminal: control characters never come in from the clipboard.
                const raw = event.clipboardData.getData("text/plain");
                const text = cleanPaste(raw);
                if (text === raw && !(singleLine && text.includes("\n"))) return;
                event.preventDefault();
                void pasted(text);
              }}
            />
          </div>
          <IconButton size="s" className={styles.run} label={t("box.run")} data-testid="run" disabled={!draft.trim() || box.refused} onClick={() => void submit()}>
            <CornerDownLeft />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

/** cmd reads one line: pasted lines become commands run one after the other. */
const oneLine = (text: string) => text.replace(/\r?\n/g, " & ");

function lineHeight(element: HTMLElement): number {
  return parseFloat(getComputedStyle(element).lineHeight) || 0;
}
