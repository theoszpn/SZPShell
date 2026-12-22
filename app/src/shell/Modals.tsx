import { useModals } from "../state/modals";
import { SerialDialog } from "../views/machines/SerialDialog";
import { SshDialog } from "../views/machines/SshDialog";
import { Tour } from "../views/tour/Tour";

export function Modals() {
  const modal = useModals((s) => s.modal);
  const close = useModals((s) => s.close);
  if (modal?.type === "ssh") return <SshDialog onClose={close} />;
  if (modal?.type === "serial") return <SerialDialog onClose={close} />;
  return modal?.type === "tour" ? <Tour onClose={close} /> : null;
}
