// What can be done with a link. "Open" goes through files.open, which refuses anything that could run.
import { t } from "../../i18n";
import { platform } from "../../platform";
import { useSettings } from "../../state/settings";
import { useUi, type LinkTarget } from "../../state/ui";
import { useClaude } from "../../state/claude";
import { besidePane } from "../../state/companion";
import { useWorkspaces } from "../../state/workspaces";
import { goTo } from "../goTo";

export type LinkAction = "open" | "editor" | "folder" | "copy" | "go";
type Target = Omit<LinkTarget, "x" | "y">;

export function actionsFor(target: Target): LinkAction[] {
  if (target.kind === "web") return ["open", "copy"];
  const editor: LinkAction[] = useSettings.getState().info?.vscode ? ["editor"] : [];
  if (target.dir) return ["go", "folder", ...editor, "copy"];
  return target.line && editor.length ? ["editor", "open", "folder", "copy"] : ["open", ...editor, "folder", "copy"];
}

/** What Ctrl+click does. */
export const defaultAction = (target: Target): LinkAction => actionsFor(target)[0]!;

export async function activate(action: LinkAction, target: Target): Promise<void> {
  // A refusal by the computer reads like a failure of the action.
  await perform(action, target).catch(() => useUi.getState().fail(t("link.failed")));
}

async function perform(action: LinkAction, target: Target): Promise<void> {
  const fail = (key: string) => useUi.getState().fail(t(key));
  if (action === "copy") return platform.system.copy(target.target).catch(() => fail("error.clipboard"));
  if (action === "open") {
    const opened = target.kind === "web" ? await platform.files.openLink(target.target) : await platform.files.open(target.target);
    if (!opened) fail(target.kind === "web" ? "link.failed" : "link.refused");
  } else if (action === "editor") {
    if (!(await platform.files.openInEditor(target.target, target.line ?? undefined, target.column ?? undefined))) fail("link.failed");
  } else if (action === "folder") {
    if (!(await platform.files.showInFolder(target.target))) fail("link.failed");
  } else {
    const { terminalOf } = useWorkspaces.getState();
    const near = Object.entries(useClaude.getState().beside).find(([, each]) => each.terminalId === target.terminalId);
    const pane = near ? besidePane(near[0]) : Object.keys(terminalOf).find((id) => terminalOf[id] === target.terminalId);
    if (pane) await goTo(target.terminalId, pane, target.target);
  }
}
