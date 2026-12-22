// If the interface itself fails, say so and offer to reload: the terminals keep running in the host.
import { Component, type ReactNode } from "react";
import { Button } from "../components/Button";
import { ErrorState } from "../components/Feedback";
import { t } from "../i18n";

export class CrashBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return <ErrorState title={t("error.start")} action={<Button onClick={() => location.reload()}>{t("action.retry")}</Button>} />;
  }
}
