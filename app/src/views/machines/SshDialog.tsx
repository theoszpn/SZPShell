// Saved machines reached over SSH (SPEC 10.2), and the short guide to a key. Passwords are asked by
// ssh itself, in the terminal.
import { isMac } from "../../lib/os";
import type { SshHost } from "@szpshell/core/types";
import { CornerDownLeft, Network, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Switch } from "../../components/Choice";
import { EmptyState, Skeleton } from "../../components/Feedback";
import { Field, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { Foldable } from "../../components/Text";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { insertText } from "../../state/active";
import { useUi } from "../../state/ui";
import { useWorkspaces } from "../../state/workspaces";
import styles from "./machines.module.css";

const NEW: SshHost = { id: "", name: "", host: "raspberrypi.local", user: "pi", port: 22, keyFile: null, integration: true };

/** ssh reads anything starting with "-" as an option, and a space would split the address. */
const PLAIN = /^[^\s-][^\s]*$/;

export function SshDialog({ onClose }: { onClose: () => void }) {
  const [hosts, setHosts] = useState<SshHost[] | "loading" | "failed">("loading");
  const [editing, setEditing] = useState<SshHost | null>(null);
  const load = () => platform.state.sshHosts().then(setHosts, () => setHosts("failed"));
  useEffect(() => void load(), []);

  const save = async (next: SshHost[]) => {
    setHosts(next);
    await platform.state.saveSshHosts(next).catch(() => useUi.getState().fail(t("error.save")));
  };
  const connect = (host: SshHost) => {
    onClose();
    void useWorkspaces.getState().open({ profileId: "ssh", sshHostId: host.id, title: host.name });
  };
  const erase = async (host: SshHost) => {
    const yes = await useUi.getState().ask({ title: t("ssh.deleteTitle", { name: host.name }), body: t("settings.data.confirm.body"), action: t("action.delete"), danger: true });
    if (yes && Array.isArray(hosts)) await save(hosts.filter((h) => h.id !== host.id));
  };

  const valid = editing !== null && editing.name.trim() !== "" && PLAIN.test(editing.host) && PLAIN.test(editing.user) && editing.port >= 1 && editing.port <= 65535;
  const keep = () => {
    if (!editing || !Array.isArray(hosts) || !valid) return;
    const made = { ...editing, name: editing.name.trim(), id: editing.id || `ssh-${Date.now().toString(36)}` };
    void save(editing.id ? hosts.map((h) => (h.id === made.id ? made : h)) : [...hosts, made]);
    setEditing(null);
  };

  const sample = Array.isArray(hosts) && hosts[0] ? `${hosts[0].user}@${hosts[0].host}` : "pi@raspberrypi.local";
  const guide = [
    ["ssh.key.make", "ssh-keygen -t ed25519"],
    ["ssh.key.send", `${isMac() ? "cat ~/.ssh/id_ed25519.pub" : "Get-Content $HOME\\.ssh\\id_ed25519.pub"} | ssh ${sample} "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"`],
    ["ssh.key.test", `ssh ${sample}`],
  ] as const;

  if (editing) {
    const set = (patch: Partial<SshHost>) => setEditing({ ...editing, ...patch });
    return (
      <Modal
        title={t(editing.id ? "ssh.edit" : "ssh.add")}
        onClose={() => setEditing(null)}
        testId="ssh-form"
        footer={
          <>
            <Button onClick={() => setEditing(null)}>{t("action.cancel")}</Button>
            <Button variant="primary" disabled={!valid} data-testid="ssh-save" onClick={keep}>
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className={styles.form}>
          <Field label={t("ssh.name")} htmlFor="ssh-name">
            <TextField id="ssh-name" value={editing.name} onChange={(name) => set({ name })} data-autofocus data-testid="ssh-name" />
          </Field>
          <Field label={t("ssh.host")} htmlFor="ssh-host">
            <TextField id="ssh-host" value={editing.host} onChange={(host) => set({ host })} mono data-testid="ssh-host" invalid={editing.host !== "" && !PLAIN.test(editing.host)} />
          </Field>
          <Field label={t("ssh.user")} htmlFor="ssh-user">
            <TextField id="ssh-user" value={editing.user} onChange={(user) => set({ user })} mono data-testid="ssh-user" invalid={editing.user !== "" && !PLAIN.test(editing.user)} />
          </Field>
          <Field label={t("ssh.port")} htmlFor="ssh-port">
            <TextField id="ssh-port" value={String(editing.port)} inputMode="numeric" onChange={(v) => set({ port: Number(v.replace(/\D/g, "")) || 0 })} data-testid="ssh-port" />
          </Field>
          <Field label={t("ssh.keyFile")} htmlFor="ssh-key" hint={t("ssh.keyFile.hint")}>
            <TextField id="ssh-key" value={editing.keyFile ?? ""} onChange={(v) => set({ keyFile: v.trim() ? v : null })} mono />
          </Field>
          <Switch checked={editing.integration} onChange={(integration) => set({ integration })} label={t("ssh.integration")} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={t("ssh.title")}
      onClose={onClose}
      testId="ssh-dialog"
      footer={
        <Button icon={<Plus />} data-testid="ssh-add" onClick={() => setEditing({ ...NEW })}>
          {t("ssh.add")}
        </Button>
      }
    >
      <div className={styles.form}>
        {hosts === "loading" && <Skeleton lines={2} />}
        {hosts === "failed" && (
          <p role="alert">
            {t("ssh.failed")} <Button size="s" onClick={() => void load()}>{t("action.retry")}</Button>
          </p>
        )}
        {Array.isArray(hosts) && hosts.length === 0 && (
          <EmptyState icon={<Network />} title={t("ssh.empty.title")}>
            {t("ssh.empty.body")}
          </EmptyState>
        )}
        {Array.isArray(hosts) && hosts.length > 0 && (
          <ul className={styles.list}>
            {hosts.map((host) => (
              <li key={host.id} data-testid="ssh-item">
                <span className={styles.name}>
                  <strong>{host.name}</strong>
                  <small>
                    {host.user}@{host.host}
                    {host.port !== 22 ? `:${host.port}` : ""}
                  </small>
                </span>
                <IconButton size="s" label={t("ssh.edit")} onClick={() => setEditing(host)}>
                  <Pencil />
                </IconButton>
                <IconButton size="s" label={t("ssh.delete", { name: host.name })} onClick={() => void erase(host)}>
                  <Trash2 />
                </IconButton>
                <Button size="s" variant="primary" data-testid="ssh-connect" onClick={() => connect(host)}>
                  {t("ssh.connect")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div data-testid="ssh-guide">
          <Foldable summary={t("ssh.key.title")}>
            <ol className={styles.guide}>
              {guide.map(([key, command]) => (
                <li key={key}>
                  <span>{t(key)}</span>
                  <code>{command}</code>
                  <Button
                    size="s"
                    icon={<CornerDownLeft />}
                    onClick={() => {
                      onClose();
                      void insertText(command);
                    }}
                  >
                    {t("action.insert")}
                  </Button>
                </li>
              ))}
            </ol>
          </Foldable>
        </div>
      </div>
    </Modal>
  );
}
