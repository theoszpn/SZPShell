import type { Project, ProjectAction, ProjectGroup } from "@szpshell/core/types";
import { Bot, ChevronDown, CircleAlert, CircleHelp, Code, Ellipsis, FolderOpen, GitBranch, Layers, Pencil, Play, RefreshCw, SquareTerminal, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Menu, MenuItem, MenuNote, MenuTitle } from "../../components/Menu";
import { Card, Tag } from "../../components/Surface";
import { t } from "../../i18n";
import { actionFolder, isLive } from "../../lib/projectRun";
import { middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { mustSucceed } from "../../state/attempt";
import { useClaude } from "../../state/claude";
import { actionsOf, mainAction, runKey, useProjects } from "../../state/projects";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { useWorkspaces } from "../../state/workspaces";
import { EditProject } from "./EditProject";
import { GroupDialog } from "./GroupDialog";
import { RunLine } from "./RunLine";
import styles from "./projects.module.css";

export function reasonText(action: ProjectAction): string {
  if (action.source !== "user") return t(action.reason.key, { detail: action.reason.detail });
  // A detected command the user rewrote still carries the reason it was found.
  return t(action.reason.key === "projects.reason.user" ? "projects.reason.user" : "projects.reason.edited");
}

export function ProjectCard({ project, first }: { project: Project; first: boolean }) {
  const branch = useProjects((s) => s.branches[project.id]);
  const runs = useProjects((s) => s.runs);
  const problems = useProjects((s) => s.problems);
  const vscode = useSettings((s) => s.info?.vscode ?? false);
  const claude = useClaude((s) => s.installed);
  const [menu, setMenu] = useState<{ kind: "actions" | "more"; anchor: HTMLElement } | null>(null);
  const [dialog, setDialog] = useState<"edit" | { group: ProjectGroup | null } | null>(null);
  const { start, startGroup, refresh, remove, save } = useProjects.getState();

  const shown = actionsOf(project).filter((a) => !a.hidden);
  const main = mainAction(project);
  const others = shown.filter((a) => a !== main);
  const folder = actionFolder(project.path, main?.cwd ?? "");
  const running = shown.filter((a) => runs[runKey(project.id, a.id)]);
  const mainRunning = main !== null && isLive(runs[runKey(project.id, main.id)]);

  const close = (action: () => unknown) => () => {
    setMenu(null);
    void action();
  };
  const terminal = () => void useWorkspaces.getState().open({ cwd: project.path, newWorkspace: false });
  const session = () => {
    useUi.getState().show("claude");
    useClaude.getState().openDialog({ type: "new", night: false, folder: project.path });
  };
  const erase = async () => {
    const yes = await useUi.getState().ask({ title: t("projects.removeTitle", { name: project.name }), body: t("projects.removeBody"), action: t("projects.remove"), danger: true });
    if (yes) await remove(project.id);
  };

  return (
    <Card className={styles.card} data-testid="project-card" data-project={project.name}>
      <div className={styles.title}>
        <h2>{project.name}</h2>
        {branch && (
          <span className={styles.branch} title={t("pane.branch", { name: branch })}>
            <GitBranch aria-hidden />
            {branch}
          </span>
        )}
        <IconButton size="s" label={t("projects.more", { name: project.name })} data-testid="project-more" aria-haspopup="menu" onClick={(e) => setMenu({ kind: "more", anchor: e.currentTarget })}>
          <Ellipsis />
        </IconButton>
      </div>
      <p className={styles.path} title={project.path}>
        {middlePath(project.path, 52)}
      </p>
      <span className={styles.tags}>
        {project.types.map((type) => (
          <Tag key={type}>{t(`projects.type.${type}`)}</Tag>
        ))}
      </span>

      {shown.length === 0 ? (
        <div className={styles.none} data-testid="no-action">
          <p>{t("projects.noAction")}</p>
          <Button size="s" icon={<Pencil />} onClick={() => setDialog("edit")}>
            {t("projects.addAction")}
          </Button>
        </div>
      ) : (
        <div className={styles.start}>
          {main && (
            <Button variant="primary" icon={<Play />} data-testid="project-start" disabled={mainRunning} data-autofocus={first || undefined} title={`${main.command}\n${reasonText(main)}`} onClick={() => void start(project.id, main.id)}>
              {t("projects.start")} {main.label}
            </Button>
          )}
          {others.length > 0 && (
            <Button icon={<ChevronDown />} data-testid="project-actions" aria-haspopup="menu" onClick={(e) => setMenu({ kind: "actions", anchor: e.currentTarget })}>
              {t("projects.actions")}
            </Button>
          )}
          {project.groups.map((group) => (
            <Button key={group.id} icon={<Layers />} data-testid="project-group" title={t("projects.group.start", { name: group.name })} onClick={() => void startGroup(project.id, group)}>
              {group.name}
            </Button>
          ))}
          {main && (
            <IconButton size="s" label={t("projects.why", { command: main.command, reason: reasonText(main) })} data-testid="project-why" onClick={(e) => setMenu({ kind: "actions", anchor: e.currentTarget })}>
              <CircleHelp />
            </IconButton>
          )}
        </div>
      )}
      {shown.length > 0 && (
        <p className={styles.quiet} title={folder} data-testid="project-shell">
          {t("projects.confirm.where", { folder: middlePath(folder, 40) })}
        </p>
      )}

      {shown.map((action) => {
        const key = runKey(project.id, action.id);
        const problem = problems[key];
        return (
          problem && (
            <div key={key} className={styles.problem} role="alert" data-testid="project-problem">
              <CircleAlert aria-hidden />
              <span title={problem.folder}>{t(`projects.problem.${problem.kind}`, { folder: middlePath(problem.folder, 48) })}</span>
              <IconButton size="s" label={t("action.dismiss")} onClick={() => useProjects.getState().dismissProblem(key)}>
                <X />
              </IconButton>
            </div>
          )
        );
      })}

      {running.map((action) => (
        <RunLine key={action.id} project={project} action={action} />
      ))}

      <div className={styles.shortcuts}>
        <Button size="s" variant="ghost" icon={<SquareTerminal />} data-testid="project-terminal" onClick={terminal}>
          {t("projects.terminal")}
        </Button>
        {claude && (
          <Button size="s" variant="ghost" icon={<Bot />} data-testid="project-claude" onClick={session}>
            {t("projects.claude")}
          </Button>
        )}
        {vscode && (
          <Button size="s" variant="ghost" icon={<Code />} onClick={() => mustSucceed(platform.files.openInEditor(project.path), "error.folder")}>
            VS Code
          </Button>
        )}
        <Button size="s" variant="ghost" icon={<FolderOpen />} data-testid="project-folder" onClick={() => mustSucceed(platform.files.showInFolder(project.path), "error.folder")}>
          {t("projects.folder")}
        </Button>
      </div>

      <Menu open={menu?.kind === "actions"} onClose={() => setMenu(null)} anchor={menu?.anchor ?? null} label={t("projects.actions")} testId="project-action-list">
        {main && <MenuTitle>{reasonText(main)}</MenuTitle>}
        {others.length === 0 && <MenuNote>{main?.command}</MenuNote>}
        {others.map((action) => (
          <MenuItem key={action.id} icon={<Play />} testId="project-action" onSelect={close(() => start(project.id, action.id))}>
            <span className={styles.menuItem} title={action.command}>
              <span>{action.label}</span>
              <small>{reasonText(action)}</small>
            </span>
          </MenuItem>
        ))}
      </Menu>
      <Menu open={menu?.kind === "more"} onClose={() => setMenu(null)} anchor={menu?.anchor ?? null} align="end" label={t("projects.more", { name: project.name })}>
        <MenuItem icon={<Pencil />} testId="project-edit" onSelect={close(() => setDialog("edit"))}>
          {t("projects.edit")}
        </MenuItem>
        {shown.length > 1 && (
          <MenuItem icon={<Layers />} testId="project-new-group" onSelect={close(() => setDialog({ group: null }))}>
            {t("projects.group.new")}
          </MenuItem>
        )}
        {project.groups.map((group) => (
          <MenuItem key={group.id} icon={<Layers />} onSelect={close(() => setDialog({ group }))}>
            {t("projects.group.edit", { name: group.name })}
          </MenuItem>
        ))}
        <MenuItem icon={<RefreshCw />} testId="project-refresh" onSelect={close(() => refresh(project.id))}>
          {t("projects.refresh")}
        </MenuItem>
        <MenuItem icon={<Trash2 />} testId="project-remove" onSelect={close(erase)}>
          {t("projects.remove")}
        </MenuItem>
      </Menu>
      {dialog === "edit" && <EditProject project={project} onSave={save} onClose={() => setDialog(null)} />}
      {dialog !== null && dialog !== "edit" && <GroupDialog project={project} group={dialog.group} onSave={save} onClose={() => setDialog(null)} />}
    </Card>
  );
}
