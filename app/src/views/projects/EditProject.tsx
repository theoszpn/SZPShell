// Name, and the actions: rename, change the command, reorder, hide, choose the main one, add one's own.
import type { Project, ProjectAction, ProjectActionRole } from "@szpshell/core/types";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Checkbox } from "../../components/Choice";
import { Field, Select, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { withCommand } from "../../lib/projectRun";
import { actionsOf, mainAction } from "../../state/projects";
import { reasonText } from "./ProjectCard";
import styles from "./projects.module.css";

const ROLES: ProjectActionRole[] = ["start", "test", "build", "install", "other"];

export function EditProject({ project, onSave, onClose }: { project: Project; onSave: (project: Project) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const [actions, setActions] = useState<ProjectAction[]>(() => actionsOf(project));
  const [main, setMain] = useState(mainAction(project)?.id ?? "");
  const change = (id: string, patch: Partial<ProjectAction>) => setActions((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const retype = (id: string, command: string) => {
    const saved = actionsOf(project).find((a) => a.id === id);
    const detected = project.detected.some((a) => a.id === id);
    setActions((list) =>
      list.map((a) => {
        if (a.id !== id) return a;
        if (!saved) return { ...a, command };
        const next = withCommand(saved, command, detected);
        // The name, kind and place chosen in this dialog stay.
        return { ...a, command: next.command, source: next.source, confirmed: next.confirmed };
      }),
    );
  };
  const move = (index: number, step: number) =>
    setActions((list) => {
      const next = [...list];
      const [moved] = next.splice(index, 1);
      next.splice(index + step, 0, moved!);
      return next;
    });
  const add = () =>
    setActions((list) => [...list, { id: `user-${Date.now().toString(36)}`, label: "", command: "", role: list.length ? "other" : "start", cwd: "", reason: { key: "projects.reason.user", detail: "" }, source: "user", hidden: false, confirmed: true }]);
  const valid = name.trim() !== "" && actions.every((a) => a.label.trim() !== "" && a.command.trim() !== "");

  const keep = () => {
    void onSave({ ...project, name: name.trim(), chosen: actions, mainActionId: actions.some((a) => a.id === main) ? main : (actions.find((a) => a.role === "start")?.id ?? null) });
    onClose();
  };

  return (
    <Modal
      wide
      title={t("projects.edit")}
      onClose={onClose}
      testId="edit-project"
      footer={
        <>
          <Button icon={<Plus />} data-testid="add-action" onClick={add}>
            {t("projects.addAction")}
          </Button>
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" disabled={!valid} data-testid="project-save" onClick={keep}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field label={t("projects.name")} htmlFor="project-name">
          <TextField id="project-name" value={name} onChange={setName} data-autofocus />
        </Field>
        <p className={styles.quiet}>{t("projects.edit.shell")}</p>
        {actions.map((action, index) => (
          <fieldset key={action.id} className={styles.action} data-testid="edit-action">
            <legend>{reasonText(action)}</legend>
            <div className={styles.actionRow}>
              <TextField value={action.label} onChange={(label) => change(action.id, { label })} aria-label={t("projects.action.label")} placeholder={t("projects.action.label")} data-testid="action-label" />
              <Select<ProjectActionRole> label={t("projects.action.role")} value={action.role} onChange={(role) => change(action.id, { role })} options={ROLES.map((value) => ({ value, label: t(`projects.role.${value}`) }))} />
              <IconButton size="s" label={t("projects.action.up")} disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowUp />
              </IconButton>
              <IconButton size="s" label={t("projects.action.down")} disabled={index === actions.length - 1} onClick={() => move(index, 1)}>
                <ArrowDown />
              </IconButton>
              {action.source === "user" && (
                <IconButton size="s" label={t("action.delete")} onClick={() => setActions((list) => list.filter((a) => a.id !== action.id))}>
                  <Trash2 />
                </IconButton>
              )}
            </div>
            <TextField
              value={action.command}
              mono
              onChange={(command) => retype(action.id, command)}
              aria-label={t("projects.action.command")}
              placeholder={t("projects.action.command")}
              data-testid="action-command"
            />
            <div className={styles.actionRow}>
              <Checkbox checked={!action.hidden} onChange={(shown) => change(action.id, { hidden: !shown })} label={t("projects.action.shown")} />
              <label className={styles.main}>
                <input type="radio" name="main-action" checked={main === action.id} onChange={() => setMain(action.id)} />
                {t("projects.action.main")}
              </label>
            </div>
          </fieldset>
        ))}
      </div>
    </Modal>
  );
}
