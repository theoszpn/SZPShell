// Folders (SPEC 7.4): find one by part of its name, or pick a pinned or recent one; optionally the
// files of the active terminal's folder. Nothing here deletes.
import type { FolderHit } from "@szpshell/core/types";
import { Folder, ListTree, Pin, PinOff, Search } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton } from "../../components/Button";
import { TextField } from "../../components/Field";
import { t } from "../../i18n";
import { baseName, middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { useActiveTerminal } from "../../state/active";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { SidePanel } from "../../shell/SidePanel";
import { goToFolder } from "./go";
import { FileTree } from "./FileTree";
import styles from "./folders.module.css";

export const closeAfterUse = () => {
  const ui = useUi.getState();
  if (!ui.pinned) ui.closePanel();
};

export function FoldersPanel() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FolderHit[] | null>(null);
  const [recent, setRecent] = useState<FolderHit[] | "loading" | "failed">("loading");
  const [tree, setTree] = useState(() => localStorage.getItem("szpshell.tree") === "1");
  const pinned = useSettings((s) => s.settings.pinnedFolders);
  const update = useSettings((s) => s.update);
  const active = useActiveTerminal();
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => void platform.files.recentFolders(8).then(setRecent, () => setRecent("failed")), []);
  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let live = true;
    void platform.files.findFolders(query, 12).then((hits) => live && setFound(hits), () => live && setFound([]));
    return () => void (live = false);
  }, [query]);

  const choose = (path: string) => {
    closeAfterUse();
    void goToFolder(path);
  };
  const pin = (path: string) => update({ pinnedFolders: pinned.includes(path) ? pinned.filter((p) => p !== path) : [...pinned, path] });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && found?.[0]) return choose(found[0].path);
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [...list.current!.querySelectorAll<HTMLElement>("[data-row]")];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at < 0 && !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    const next = at + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) list.current!.querySelector<HTMLElement>("input")?.focus();
    else rows[Math.min(next, rows.length - 1)]?.focus();
  };

  const row = (path: string, source?: FolderHit["source"]) => (
    <li key={path} className={styles.item}>
      <button type="button" className={styles.folder} data-row data-testid="folder-item" title={path} onClick={() => choose(path)}>
        <Folder aria-hidden />
        <span className={styles.name}>
          <span>{baseName(path)}</span>
          <small>{middlePath(path, 36)}</small>
        </span>
        {source && <span className={styles.source}>{t(`folders.source.${source}`)}</span>}
      </button>
      <IconButton size="s" className={styles.pin} label={t(pinned.includes(path) ? "folders.unpin" : "folders.pin", { name: baseName(path) })} data-testid="folder-pin" onClick={() => pin(path)}>
        {pinned.includes(path) ? <PinOff /> : <Pin />}
      </IconButton>
    </li>
  );

  const others = Array.isArray(recent) ? recent.filter((hit) => !pinned.includes(hit.path)) : [];
  return (
    <SidePanel title={t("folders.title")} testId="panel-folders">
      <div ref={list} className={styles.content} onKeyDown={onKeyDown}>
        <div className={styles.search}>
          <TextField value={query} onChange={setQuery} data-autofocus data-testid="folder-search" aria-label={t("folders.search")} placeholder={t("folders.search")} prefix={<Search aria-hidden />} />
        </div>
        {found !== null ? (
          found.length === 0 ? (
            <p className={styles.note} role="status">
              {t("folders.none", { query })}
            </p>
          ) : (
            <ul className={styles.list} aria-label={t("folders.results")} data-testid="folder-results">
              {found.map((hit) => row(hit.path, hit.source))}
            </ul>
          )
        ) : (
          <>
            {pinned.length > 0 && (
              <>
                <h3 className={styles.heading}>{t("folders.pinned")}</h3>
                <ul className={styles.list}>{pinned.map((path) => row(path))}</ul>
              </>
            )}
            <h3 className={styles.heading}>{t("folders.recent")}</h3>
            {recent === "loading" && <p className={styles.note}>{t("folders.loading")}</p>}
            {recent === "failed" && <p className={styles.note} role="alert">{t("folders.failed")}</p>}
            {Array.isArray(recent) && others.length === 0 && <p className={styles.note}>{t("folders.noRecent")}</p>}
            <ul className={styles.list}>{others.map((hit) => row(hit.path))}</ul>
          </>
        )}
        <div className={styles.treeBar}>
          <Button
            size="s"
            variant="ghost"
            icon={<ListTree />}
            aria-expanded={tree}
            data-testid="tree-toggle"
            onClick={() => {
              setTree(!tree);
              localStorage.setItem("szpshell.tree", tree ? "0" : "1");
            }}
          >
            {t("folders.tree")}
          </Button>
        </div>
        {tree && (active?.info.cwd ? <FileTree key={active.info.cwd} root={active.info.cwd} paneId={active.paneId} /> : <p className={styles.note}>{t("folders.tree.none")}</p>)}
      </div>
    </SidePanel>
  );
}
