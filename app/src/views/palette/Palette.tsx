// Ctrl+Shift+P: one field that finds every action, saved command, folder, project and session.
import { commandFamily } from "../../lib/os";
import { appliesHere } from "../../lib/packs";
import { textFor } from "@szpshell/core/commands/index";
import type { FolderHit } from "@szpshell/core/types";
import { Bot, Folder, FolderTree, Search, SquareTerminal, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useDismiss, useFocusTrap } from "../../components/overlay";
import { VirtualList } from "../../components/VirtualList";
import { cx } from "../../components/cx";
import { currentLanguage, t } from "../../i18n";
import { searchPalette, type PaletteItem } from "../../lib/palette";
import { middlePath, baseName } from "../../lib/paths";
import { platform } from "../../platform";
import { activeTerminal, insertText } from "../../state/active";
import { useClaude } from "../../state/claude";
import { allCommands, useCommands } from "../../state/commands";
import { useProjects } from "../../state/projects";
import { useUi } from "../../state/ui";
import { showTerminal, hasTerminal } from "../claude/actions";
import { isSilent } from "../claude/model/bridge";
import { sessionName } from "../claude/model/words";
import { goToFolder } from "../folders/go";
import { actionItems } from "./actions";
import styles from "./Palette.module.css";

const ICONS: Record<PaletteItem["group"], LucideIcon> = { action: Zap, command: SquareTerminal, folder: Folder, project: FolderTree, session: Bot };

export function Palette() {
  const open = useUi((s) => s.palette);
  return open ? <Open /> : null;
}

function Open() {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [folders, setFolders] = useState<FolderHit[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const stored = useCommands((s) => s.stored);
  const projects = useProjects((s) => s.list);
  const sessions = useClaude((s) => s.sessions);
  const close = () => useUi.getState().setPalette(false);
  useDismiss(true, close, ref, null);
  useFocusTrap(true, ref);

  useEffect(() => {
    void useCommands.getState().load();
    void useProjects.getState().load();
  }, []);
  useEffect(() => {
    let live = true;
    const found = query.trim() ? platform.files.findFolders(query, 12) : platform.files.recentFolders(8);
    void found.then((hits) => live && setFolders(hits), () => live && setFolders([]));
    return () => void (live = false);
  }, [query]);

  const lang = currentLanguage();
  const kind = activeTerminal()?.info.kind;
  const family = commandFamily(kind);
  const { items, run } = useMemo(() => {
    const run = new Map<string, () => unknown>();
    const items: PaletteItem[] = [];
    const add = (item: PaletteItem, action: () => unknown) => {
      items.push(item);
      run.set(item.id, action);
    };
    for (const action of actionItems()) add(action.item, action.run);
    for (const session of Object.values(sessions)) {
      add({ id: `session-${session.id}`, group: "session", title: sessionName(session), detail: isSilent(session) ? t("claude.head.bridgeOff") : t(`claude.state.${session.state.value}`), words: `claude ${session.folder}` }, () =>
        hasTerminal(session) ? showTerminal(session.id) : (useUi.getState().show("claude"), useClaude.getState().openDialog({ type: "details", sessionId: session.id })),
      );
    }
    for (const project of projects) add({ id: `project-${project.id}`, group: "project", title: project.name, detail: middlePath(project.path, 48) }, () => useUi.getState().show("projects"));
    for (const command of allCommands(stored)) {
      const text = appliesHere(command, kind) ? textFor(command, family) : null;
      if (text !== null) add({ id: `command-${command.id}`, group: "command", title: command.title[lang], detail: text, words: command.tags.join(" ") }, () => insertText(text));
    }
    return { items, run };
  }, [stored, projects, sessions, lang, family]);

  // Folders are already ranked by their own search: they follow what the words matched.
  const hits = folders.map((f): PaletteItem => ({ id: `folder-${f.path}`, group: "folder", title: baseName(f.path), detail: middlePath(f.path, 52) }));
  const found = [...searchPalette(items, query, 40), ...hits];
  const chosen = Math.min(at, found.length - 1);

  useEffect(() => {
    ref.current?.querySelector(`[data-index="${chosen}"]`)?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const pick = (item: PaletteItem) => {
    close();
    // After the palette has handed the keyboard back.
    requestAnimationFrame(() => void (item.group === "folder" ? goToFolder(item.id.slice("folder-".length)) : run.get(item.id)?.()));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setAt((chosen + (event.key === "ArrowDown" ? 1 : -1) + found.length) % Math.max(1, found.length));
    } else if (event.key === "Enter" && found[chosen]) {
      event.preventDefault();
      pick(found[chosen]);
    } else if (event.key === "Tab") event.preventDefault();
  };

  return createPortal(
    <div className={styles.scrim}>
      <div ref={ref} className={styles.palette} role="dialog" aria-modal="true" aria-label={t("palette.title")} data-testid="palette">
        <div className={styles.field}>
          <Search aria-hidden />
          <input
            data-autofocus
            value={query}
            data-testid="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={found[chosen] ? `palette-${chosen}` : undefined}
            aria-label={t("palette.field")}
            placeholder={t("palette.field")}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className={styles.results}>
          {found.length === 0 && <p className={styles.none} role="status">{t("palette.none", { query })}</p>}
          {found.length > 0 && (
            <VirtualList
              items={found.map((item, index) => ({ item, index }))}
              keyOf={(r) => r.item.id}
              label={t("palette.results")}
              id="palette-results"
              role="listbox"
              className={styles.list}
              render={({ item, index }) => {
                const Icon = ICONS[item.group];
                return (
                  <button
                    type="button"
                    id={`palette-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === chosen}
                    className={cx(styles.item, index === chosen && styles.chosen)}
                    data-testid="palette-item"
                    data-group={item.group}
                    onClick={() => pick(item)}
                  >
                    <Icon aria-hidden />
                    <span className={styles.title}>{item.title}</span>
                    <span className={styles.detail}>{item.detail}</span>
                    {item.shortcut ? <kbd>{item.shortcut}</kbd> : <span className={styles.group}>{t(`palette.group.${item.group}`)}</span>}
                  </button>
                );
              }}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
