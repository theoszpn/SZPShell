// A group: several actions started together, side by side, in the order they were ticked.
import type { Project, ProjectGroup } from "@szpshell/core/types";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Choice";
import { Field, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { actionsOf } from "../../state/projects";
import styles from "./projects.module.css";

export function GroupDialog({ project, group, onSave, onClose }: { project: Project; group: ProjectGroup | null; onSave: (project: Project) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(group?.name ?? "");
  const [ids, setIds] = useState<string[]>(group?.actionIds ?? []);
  const [wait, setWait] = useState(group?.waitForAddress ?? false);
  const actions = actionsOf(project).filter((a) => !a.hidden);
  const rest = project.groups.filter((g) => g.id !== group?.id);
  const done = (groups: ProjectGroup[]) => {
    void onSave({ ...project, groups });
    onClose();
  };

  return (
    <Modal
      title={t(group ? "projects.group.edit" : "projects.group.new", { name: group?.name ?? "" })}
      onClose={onClose}
      testId="group-dialog"
      footer={
        <>
          {group && (
            <Button variant="danger" onClick={() => done(rest)}>
              {t("action.delete")}
            </Button>
          )}
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" disabled={!name.trim() || ids.length < 2} data-testid="group-save" onClick={() => done([...rest, { id: group?.id ?? `group-${Date.now().toString(36)}`, name: name.trim(), actionIds: ids, waitForAddress: wait }])}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field label={t("projects.group.name")} htmlFor="group-name">
          <TextField id="group-name" value={name} onChange={setName} data-autofocus data-testid="group-name" />
        </Field>
        <fieldset className={styles.action}>
          <legend>{t("projects.group.actions")}</legend>
          {actions.map((action) => (
            <span key={action.id} className={styles.groupRow} data-testid="group-action">
              <Checkbox checked={ids.includes(action.id)} onChange={(on) => setIds(on ? [...ids, action.id] : ids.filter((id) => id !== action.id))} label={action.label} />
              {ids.includes(action.id) && <small>{t("projects.group.order", { number: ids.indexOf(action.id) + 1 })}</small>}
            </span>
          ))}
        </fieldset>
        <Checkbox checked={wait} onChange={setWait} label={t("projects.group.wait")} />
      </div>
    </Modal>
  );
}
