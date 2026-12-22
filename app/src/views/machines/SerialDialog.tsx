// Boards on USB (SPEC 10.3): the ports by their names, and the speed.
import type { SerialPortInfo } from "@szpshell/core/types";
import { RefreshCw, Usb } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/Button";
import { EmptyState, Skeleton } from "../../components/Feedback";
import { Select } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { SERIAL_DEFAULTS, useWorkspaces } from "../../state/workspaces";
import styles from "./machines.module.css";

const SPEEDS = ["9600", "19200", "38400", "57600", "74880", "115200", "230400", "460800", "921600"];

export function SerialDialog({ onClose }: { onClose: () => void }) {
  const [ports, setPorts] = useState<SerialPortInfo[] | "loading" | "failed">("loading");
  const [speed, setSpeed] = useState(String(SERIAL_DEFAULTS.baudRate));
  const load = useCallback(() => {
    setPorts("loading");
    void platform.system.serialPorts().then(setPorts, () => setPorts("failed"));
  }, []);
  useEffect(load, [load]);

  const connect = (port: SerialPortInfo) => {
    onClose();
    void useWorkspaces.getState().open({ profileId: "serial", title: port.path, serial: { path: port.path, ...SERIAL_DEFAULTS, baudRate: Number(speed) } });
  };

  return (
    <Modal
      title={t("serial.title")}
      onClose={onClose}
      testId="serial-dialog"
      footer={
        <Button icon={<RefreshCw />} onClick={load}>
          {t("serial.again")}
        </Button>
      }
    >
      <div className={styles.form}>
        <label className={styles.speed}>
          <span>{t("serial.speed")}</span>
          <Select label={t("serial.speed")} value={speed} onChange={setSpeed} options={SPEEDS.map((value) => ({ value, label: value }))} />
        </label>
        {ports === "loading" && <Skeleton lines={2} />}
        {ports === "failed" && <p role="alert">{t("serial.failed")}</p>}
        {Array.isArray(ports) && ports.length === 0 && (
          <EmptyState icon={<Usb />} title={t("serial.none.title")}>
            {t("serial.none.body")}
          </EmptyState>
        )}
        {Array.isArray(ports) && ports.length > 0 && (
          <ul className={styles.list}>
            {ports.map((port) => (
              <li key={port.path} data-testid="serial-port">
                <span className={styles.name}>
                  <strong>{port.name}</strong>
                  <small>{[port.path, port.manufacturer].filter(Boolean).join(" · ")}</small>
                </span>
                <Button size="s" variant="primary" data-testid="serial-connect" onClick={() => connect(port)}>
                  {t("ssh.connect")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
