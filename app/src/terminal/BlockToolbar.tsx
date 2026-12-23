// The actions of one block, shown on hover or when the block is chosen with the keyboard.
import { familyOf } from "@szpshell/core/shell/paths";
import type { Block, TerminalInfo } from "@szpshell/core/types";
import { BookmarkPlus, Copy, FoldVertical, Link2, PanelRight, RotateCcw, ScrollText, UnfoldVertical } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../components/Button";
import { cx } from "../components/cx";
import { Menu, MenuItem, MenuNote } from "../components/Menu";
import { t } from "../i18n";
import { platform } from "../platform";
import { useUi } from "../state/ui";
import { isRefusal } from "./blocks/foldPlan";
import { saveCommand } from "./blocks/saveCommand";
import type { TerminalController } from "./controller";
import { existing, type Found } from "./links/provider";
import styles from "./BlockLayer.module.css";

/** Lines of output searched for links, and links listed. */
const SEARCHED = 300;
const LISTED = 20;

export function BlockToolbar({ terminal, info, block }: { terminal: TerminalController; info: TerminalInfo; block: Block }) {
  const [links, setLinks] = useState<{ anchor: HTMLElement; found: Found[] | null } | null>(null);
  const keeper = terminal.blocks!;
  const folded = keeper.isFolded(block.id);
  const plan = terminal.foldPlan(block.id);
  const refusal = isRefusal(plan) ? plan : null;
  const canFold = folded || keeper.hasOutputToFold(block);
  const runnable = terminal.box?.active() ?? false;
  const done = () => {
    terminal.select(null);
    terminal.focus();
  };
  const copy = (text: string) => {
    void platform.system.copy(text).catch(() => useUi.getState().fail(t("error.clipboard")));
    done();
  };

  const listLinks = async (anchor: HTMLElement) => {
    setLinks({ anchor, found: null });
    const lines = keeper.outputText(block.id).split("\n").slice(-SEARCHED);
    const all = (await Promise.all(lines.map((line) => existing(info.id, block.cwd, line)))).flat();
    const unique = [...new Map(all.map((f) => [`${f.target.target}:${f.target.line}`, f])).values()];
    setLinks({ anchor, found: unique.slice(0, LISTED) });
  };

  return (
    <div className={styles.actions} role="toolbar" aria-label={t("blocks.actions")} data-testid="block-toolbar">
      <IconButton size="s" label={t("blocks.copyCommand")} data-testid="block-copy-command" onClick={() => copy(block.command)}>
        <Copy />
      </IconButton>
      <IconButton size="s" label={t("blocks.copyOutput")} data-testid="block-copy-output" onClick={() => copy(keeper.outputText(block.id))}>
        <ScrollText />
      </IconButton>
      <IconButton
        size="s"
        label={t(runnable ? "blocks.again" : "blocks.againWait")}
        aria-disabled={!runnable}
        className={cx(!runnable && styles.off)}
        data-testid="block-again"
        onClick={() => {
          if (!runnable) return useUi.getState().fail(t("blocks.againWait"));
          terminal.select(null);
          terminal.box!.replace(block.command);
          terminal.box!.focus();
        }}
      >
        <RotateCcw />
      </IconButton>
      {canFold && (
        <IconButton
          size="s"
          label={refusal ? t(`blocks.foldNo.${refusal}`) : t(plan === "side" ? "blocks.showFolded" : folded ? "blocks.unfold" : "blocks.fold")}
          aria-disabled={refusal !== null}
          className={cx(refusal !== null && styles.off)}
          data-testid="block-fold"
          // The side view keeps the keyboard it has just taken.
          onClick={() => void terminal.toggleFold(block.id).then((where) => (where === "side" ? terminal.select(null) : done()))}
        >
          {folded ? <UnfoldVertical /> : <FoldVertical />}
        </IconButton>
      )}
      <IconButton
        size="s"
        label={t("blocks.output")}
        data-testid="block-output"
        onClick={() => {
          useUi.getState().showOutput({ command: block.command, text: keeper.outputText(block.id) });
          terminal.select(null);
        }}
      >
        <PanelRight />
      </IconButton>
      <IconButton size="s" label={t("blocks.links")} data-testid="block-links" onClick={(e) => void listLinks(e.currentTarget)}>
        <Link2 />
      </IconButton>
      <IconButton
        size="s"
        label={t("blocks.save")}
        data-testid="block-save"
        onClick={() => {
          void saveCommand(block.command, familyOf(info.kind) ?? "powershell");
          done();
        }}
      >
        <BookmarkPlus />
      </IconButton>
      <Menu open={links !== null} onClose={() => setLinks(null)} anchor={links?.anchor ?? null} align="end" label={t("blocks.links")} testId="block-links-list">
        {links && links.found === null && <MenuNote>{t("blocks.linksLoading")}</MenuNote>}
        {links?.found?.length === 0 && <MenuNote>{t("blocks.linksNone")}</MenuNote>}
        {links?.found?.map(({ target }) => (
          <MenuItem
            key={`${target.target}:${target.line}`}
            onSelect={() => {
              const rect = links.anchor.getBoundingClientRect();
              setLinks(null);
              useUi.getState().showLinkMenu({ ...target, x: rect.left, y: rect.bottom });
            }}
          >
            <span title={target.target}>
              {target.target.split("\\").slice(-2).join("\\")}
              {target.line ? `:${target.line}` : ""}
            </span>
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}
