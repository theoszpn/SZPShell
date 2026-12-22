// Under a serial terminal: send a line, choose its ending, release the port for an upload.
import type { TerminalInfo } from "@szpshell/core/types";
import { Clock, Eraser, Plug, Save, Send, Unplug } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Select, TextField } from "../../components/Field";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { ENDINGS, useBoard, useSerial, type LineEnding } from "../../state/serial";
import { useUi } from "../../state/ui";
import { existingController } from "../../terminal/registry";
import styles from "./machines.module.css";

export function SerialBar({ info }: { info: TerminalInfo }) {
  const board = useBoard(info.id);
  const [line, setLine] = useState("");
  const set = (patch: Partial<typeof board>) => useSerial.getState().set(info.id, patch);
  const state = info.state === "exited" ? "closed" : board.released ? "released" : info.state === "starting" ? "reconnecting" : "connected";
  const open = state === "connected";

  const send = () => {
    if (!open) return;
    platform.terminals.write(info.id, line + ENDINGS[board.ending]);
    setLine("");
  };
  const release = async () => {
    const next = !board.released;
    if (!(await platform.terminals.serialRelease(info.id, next).catch(() => false))) return useUi.getState().fail(t("serial.releaseFailed"));
    set({ released: next });
  };
  const save = async () => {
    const text = existingController(info.id)?.text() ?? "";
    if (await platform.files.saveText("serial.txt", text).catch(() => false)) useUi.getState().tell(t("serial.saved"));
  };

  return (
    <div className={styles.serial} data-testid="serial-bar">
      <span className={cx(styles.status, open && styles.on)} data-testid="serial-status" data-state={state} role="status" title={t(`serial.state.${state}`)}>
        {open ? <Plug aria-hidden /> : <Unplug aria-hidden />}
        <span>{t(`serial.state.${state}`)}</span>
      </span>
      <TextField
        value={line}
        onChange={setLine}
        mono
        className={styles.line}
        data-testid="serial-line"
        aria-label={t("serial.line")}
        placeholder={t("serial.line")}
        onKeyDown={(e) => e.key === "Enter" && send()}
      />
      <span className={styles.ending}>
        <Select<LineEnding> label={t("serial.ending")} value={board.ending} onChange={(ending) => set({ ending })} options={(["lf", "crlf", "cr", "none"] as const).map((value) => ({ value, label: t(`serial.ending.${value}`) }))} />
      </span>
      <IconButton size="s" label={t("serial.send")} data-testid="serial-send" disabled={!open} onClick={send}>
        <Send />
      </IconButton>
      <IconButton size="s" label={t("serial.stamps")} data-testid="serial-stamps" active={board.stamps} onClick={() => set({ stamps: !board.stamps })}>
        <Clock />
      </IconButton>
      <IconButton size="s" label={t("serial.clear")} data-testid="serial-clear" onClick={() => existingController(info.id)?.term.clear()}>
        <Eraser />
      </IconButton>
      <IconButton size="s" label={t("serial.save")} data-testid="serial-save" onClick={() => void save()}>
        <Save />
      </IconButton>
      <Button size="s" data-testid="serial-release" disabled={state === "closed"} title={t("serial.releaseHint")} onClick={() => void release()}>
        {t(board.released ? "serial.take" : "serial.release")}
      </Button>
    </div>
  );
}
