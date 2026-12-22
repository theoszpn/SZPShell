// The files of one folder, following the active terminal. Folders open in place.
import type { DirEntry } from "@szpshell/core/types";
import { ChevronDown, ChevronRight, Code, Copy, CornerDownLeft, Ellipsis, ExternalLink, File, Folder, FolderInput, FolderPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { TextField } from "../../components/Field";
import { Menu, MenuItem } from "../../components/Menu";
import { VirtualList } from "../../components/VirtualList";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { insertText } from "../../state/active";
import { attempt, mustSucceed } from "../../state/attempt";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { goToFolder } from "./go";
import styles from "./folders.module.css";

interface Row {
  entry: DirEntry;
  depth: number;
}

type Listing = DirEntry[] | "loading" | "failed";

/** Quoted only when the name needs it; the same quoting is valid in PowerShell and bash for plain names. */
const quoted = (path: string) => (/[\s&()';$`]/.test(path) ? `"${path}"` : path);

export function FileTree({ root }: { root: string; paneId: string }) {
  const [listings, setListings] = useState<Record<string, Listing>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ entry: DirEntry; anchor: HTMLElement } | null>(null);
  const [naming, setNaming] = useState<{ parent: string; name: string } | null>(null);
  const vscode = useSettings((s) => s.info?.vscode ?? false);

  const read = useCallback((path: string) => {
    setListings((l) => ({ ...l, [path]: l[path] ?? "loading" }));
    void platform.files.list(path).then(
      (entries) => setListings((l) => ({ ...l, [path]: entries ? [...entries].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)) : "failed" })),
      () => setListings((l) => ({ ...l, [path]: "failed" })),
    );
  }, []);
  useEffect(() => read(root), [root, read]);

  const rows: Row[] = [];
  const walk = (path: string, depth: number) => {
    const entries = listings[path];
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      rows.push({ entry, depth });
      if (entry.dir && open.has(entry.path)) walk(entry.path, depth + 1);
    }
  };
  walk(root, 0);

  const toggle = (entry: DirEntry) => {
    const next = new Set(open);
    if (next.has(entry.path)) next.delete(entry.path);
    else {
      next.add(entry.path);
      read(entry.path);
    }
    setOpen(next);
  };

  const act = (action: (entry: DirEntry) => unknown) => () => {
    const entry = menu!.entry;
    setMenu(null);
    void action(entry);
  };

  const create = async () => {
    const { parent, name } = naming!;
    setNaming(null);
    if (!(await platform.files.createFolder(parent, name.trim()).catch(() => null))) return useUi.getState().fail(t("folders.createFailed"));
    read(parent);
  };

  const state = listings[root];
  return (
    <div className={styles.tree} data-testid="file-tree">
      <p className={styles.treeRoot} title={root}>
        <span>{middlePath(root, 34)}</span>
        <IconButton size="s" label={t("folders.newFolder")} data-testid="new-folder" onClick={() => setNaming({ parent: root, name: "" })}>
          <FolderPlus />
        </IconButton>
      </p>
      {state === "loading" && <p className={styles.note}>{t("folders.loading")}</p>}
      {state === "failed" && <p className={styles.note} role="alert">{t("folders.failed")}</p>}
      {Array.isArray(state) && state.length === 0 && <p className={styles.note}>{t("folders.empty")}</p>}
      <VirtualList
        items={rows}
        keyOf={(r) => r.entry.path}
        label={t("folders.tree")}
        role="tree"
        className={styles.treeList}
        render={({ entry, depth }) => (
          <div className={styles.node} style={{ paddingLeft: `calc(var(--space-3) * ${depth})` }}>
            <button
              type="button"
              className={styles.nodeName}
              title={entry.path}
              aria-expanded={entry.dir ? open.has(entry.path) : undefined}
              onClick={(e) => (entry.dir ? toggle(entry) : setMenu({ entry, anchor: e.currentTarget }))}
            >
              {entry.dir ? open.has(entry.path) ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden /> : <span className={styles.indent} />}
              {entry.dir ? <Folder aria-hidden /> : <File aria-hidden />}
              <span>{entry.name}</span>
            </button>
            <IconButton size="s" className={styles.pin} label={t("folders.actions", { name: entry.name })} onClick={(e) => setMenu({ entry, anchor: e.currentTarget })}>
              <Ellipsis />
            </IconButton>
          </div>
        )}
      />
      <Menu open={menu !== null} onClose={() => setMenu(null)} anchor={menu?.anchor ?? null} label={menu?.entry.name ?? ""}>
        {menu?.entry.dir && (
          <MenuItem icon={<FolderInput />} onSelect={act((e) => goToFolder(e.path))}>
            {t("link.action.go")}
          </MenuItem>
        )}
        <MenuItem icon={<ExternalLink />} onSelect={act((e) => mustSucceed(e.dir ? platform.files.showInFolder(e.path) : platform.files.open(e.path), "folders.openFailed"))}>
          {t("folders.open")}
        </MenuItem>
        {vscode && (
          <MenuItem icon={<Code />} onSelect={act((e) => mustSucceed(platform.files.openInEditor(e.path), "folders.openFailed"))}>
            {t("link.action.editor")}
          </MenuItem>
        )}
        <MenuItem icon={<Copy />} onSelect={act((e) => void attempt(platform.system.copy(e.path), "error.clipboard"))}>
          {t("link.action.copy")}
        </MenuItem>
        <MenuItem icon={<CornerDownLeft />} onSelect={act((e) => insertText(quoted(e.path)))}>
          {t("folders.insert")}
        </MenuItem>
        {menu?.entry.dir && (
          <MenuItem icon={<FolderPlus />} onSelect={act((e) => setNaming({ parent: e.path, name: "" }))}>
            {t("folders.newFolder")}
          </MenuItem>
        )}
      </Menu>
      <Dialog
        open={naming !== null}
        onClose={() => setNaming(null)}
        title={t("folders.newFolder")}
        actions={
          <>
            <Button onClick={() => setNaming(null)}>{t("action.cancel")}</Button>
            <Button variant="primary" disabled={!naming?.name.trim() || /[\\/:*?"<>|]/.test(naming.name)} onClick={() => void create()}>
              {t("folders.create")}
            </Button>
          </>
        }
      >
        <TextField
          value={naming?.name ?? ""}
          onChange={(name) => setNaming((n) => (n ? { ...n, name } : n))}
          aria-label={t("folders.newName")}
          placeholder={t("folders.newName")}
          data-autofocus
          autoFocus
          onKeyDown={(e) => e.key === "Enter" && naming?.name.trim() && !/[\\/:*?"<>|]/.test(naming.name) && void create()}
        />
      </Dialog>
    </div>
  );
}
