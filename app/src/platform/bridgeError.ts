// Shown instead of the interface when the desktop side cannot be reached. Plain DOM: nothing else runs.
import { resolveLanguage, setLanguage, t } from "../i18n";
import styles from "./bridgeError.module.css";

export function showBridgeError(): void {
  setLanguage(resolveLanguage("system", window.navigator.language));
  const message = document.createElement("p");
  message.className = styles["message"]!;
  message.setAttribute("role", "alert");
  message.dataset["testid"] = "bridge-error";
  message.textContent = t("error.bridge");
  document.body.replaceChildren(message);
}
